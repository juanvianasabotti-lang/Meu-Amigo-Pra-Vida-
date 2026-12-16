-- =============================================================================
-- Central de Relacionamento "Laços"
--   Conversas unificadas (adoção, atendimento, parcerias, convites, necessidades),
--   comunicados segmentados, perfil de lar (adoção ao contrário), necessidades
--   das ONGs assumidas por empresas, acompanhamento pós-adoção (7/30/90 dias),
--   índice de confiança, extrato mensal e linha do tempo das organizações.
-- Escrita só por funções (security definer); leitura protegida por RLS.
-- =============================================================================

-- ---------------------------------------------------------------- auxiliares
create or replace function private.org_side(p_kind public.org_kind)
returns text language sql immutable as $$
  select case when p_kind in ('ong','protetor_independente') then 'ong' else 'empresa' end
$$;

create or replace function private.my_org()
returns uuid language sql stable security definer set search_path to '' as $$
  select o.id from public.organizations o where o.owner_id = auth.uid() and o.status = 'aprovada'
  order by o.created_at limit 1
$$;

create or replace function private.my_org_side()
returns text language sql stable security definer set search_path to '' as $$
  select private.org_side(o.kind) from public.organizations o where o.id = private.my_org()
$$;

-- ---------------------------------------------------------------- conversas
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('atendimento','parceria','convite','necessidade')),
  subject text not null check (char_length(subject) between 2 and 140),
  topic text check (topic in ('duvida','suporte','denuncia','parceria','imprensa','privacidade','outro')),
  status text not null default 'aberta' check (status in ('aberta','aguardando','resolvida','arquivada')),
  priority text not null default 'normal' check (priority in ('baixa','normal','alta','urgente')),
  org_id uuid references public.organizations(id) on delete set null,
  partner_org_id uuid references public.organizations(id) on delete set null,
  animal_id uuid references public.animals(id) on delete set null,
  need_id uuid,
  created_by uuid references auth.users(id) on delete set null,
  assigned_to uuid references auth.users(id) on delete set null,
  sla_due_at timestamptz,
  first_response_at timestamptz,
  resolved_at timestamptz,
  last_message_at timestamptz not null default now(),
  last_message_preview text,
  created_at timestamptz not null default now()
);
create index conversations_last on public.conversations (last_message_at desc);
create index conversations_kind_status on public.conversations (kind, status);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'membro' check (role in ('membro','equipe')),
  last_read_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index conversation_members_user on public.conversation_members (user_id);

create table public.conversation_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid references auth.users(id) on delete set null,
  kind text not null default 'texto' check (kind in ('texto','sistema','cartao')),
  body text not null check (char_length(body) between 1 and 4000),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index conversation_messages_conv on public.conversation_messages (conversation_id, created_at);

create or replace function private.conv_member(p_conv uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.conversation_members m where m.conversation_id = p_conv and m.user_id = auth.uid())
      or (private.is_staff() and exists (select 1 from public.conversations c where c.id = p_conv and c.kind = 'atendimento'))
$$;

alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.conversation_messages enable row level security;
create policy conv_select on public.conversations for select to authenticated using (private.conv_member(id));
create policy conv_members_select on public.conversation_members for select to authenticated using (private.conv_member(conversation_id));
create policy conv_messages_select on public.conversation_messages for select to authenticated using (private.conv_member(conversation_id));

create or replace function private.conv_message_after()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v_conv public.conversations%rowtype; m record;
begin
  select * into v_conv from public.conversations where id = new.conversation_id;
  update public.conversations set last_message_at = new.created_at,
         last_message_preview = left(new.body, 140),
         first_response_at = case when first_response_at is null and new.sender_id is not null
                                   and new.sender_id is distinct from v_conv.created_by then new.created_at else first_response_at end,
         status = case when status = 'resolvida' and new.sender_id = v_conv.created_by then 'aberta' else status end
   where id = new.conversation_id;
  if new.sender_id is not null then
    update public.conversation_members set last_read_at = new.created_at
     where conversation_id = new.conversation_id and user_id = new.sender_id;
    for m in select user_id from public.conversation_members
              where conversation_id = new.conversation_id and user_id <> new.sender_id loop
      perform private.notify(m.user_id, 'mensagem', 'Nova mensagem: ' || v_conv.subject, left(new.body, 140), '/central?c=c:' || new.conversation_id::text);
    end loop;
  end if;
  return null;
end $$;
create trigger conv_message_after after insert on public.conversation_messages
  for each row execute function private.conv_message_after();

-- ---------------------------------------------------------------- comunicados
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  audience text not null check (audience in ('todos','ongs','empresas','pessoas')),
  state character(2),
  title text not null check (char_length(title) between 3 and 120),
  body text not null check (char_length(body) between 3 and 4000),
  link text check (link is null or link ~ '^(/|https://)'),
  send_email boolean not null default false,
  emailed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.announcement_reads (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

create or replace function private.announcement_visible(a public.announcements)
returns boolean language sql stable security definer set search_path to '' as $$
  select private.is_staff() or (
    (a.state is null or a.state = (select p.state from public.profiles p where p.id = auth.uid()))
    and case a.audience
      when 'todos' then true
      when 'pessoas' then (select p.account_type = 'pessoa' from public.profiles p where p.id = auth.uid())
      when 'ongs' then private.my_org_side() = 'ong'
      when 'empresas' then private.my_org_side() = 'empresa'
    end)
$$;
alter table public.announcements enable row level security;
alter table public.announcement_reads enable row level security;
create policy announcements_select on public.announcements for select to authenticated using (private.announcement_visible(announcements));
create policy announcement_reads_own on public.announcement_reads for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------- perfil de lar (adoção ao contrário)
create table public.home_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  public_id uuid not null default gen_random_uuid() unique,
  active boolean not null default true,
  species public.species[] not null default array['cao','gato']::public.species[],
  sizes public.animal_size[] not null default array['pequeno','medio','grande']::public.animal_size[],
  ages public.age_group[] not null default array['filhote','adulto','idoso']::public.age_group[],
  housing public.housing_type,
  has_yard boolean,
  window_screens boolean,
  kids boolean,
  other_pets text check (char_length(other_pets) <= 200),
  hours_alone smallint check (hours_alone between 0 and 24),
  city text, state character(2),
  about text check (char_length(about) <= 600),
  consent_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.home_profiles enable row level security;
create policy home_own_select on public.home_profiles for select to authenticated using (user_id = auth.uid());
create policy home_own_insert on public.home_profiles for insert to authenticated with check (user_id = auth.uid());
create policy home_own_update on public.home_profiles for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy home_own_delete on public.home_profiles for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------- necessidades das ONGs
create table public.org_needs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 100),
  category text not null check (category in ('racao','castracao','vacina','medicamento','areia','cobertor','transporte','material','outro')),
  quantity numeric check (quantity > 0),
  unit text check (char_length(unit) <= 20),
  description text check (char_length(description) <= 800),
  status text not null default 'aberta' check (status in ('aberta','assumida','concluida','cancelada')),
  pledged_org uuid references public.organizations(id) on delete set null,
  pledged_at timestamptz,
  fulfilled_at timestamptz,
  proof_note text check (char_length(proof_note) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index org_needs_status on public.org_needs (status, created_at desc);
alter table public.conversations add constraint conversations_need_fk foreign key (need_id) references public.org_needs(id) on delete set null;
alter table public.org_needs enable row level security;
create policy needs_public_select on public.org_needs for select to anon, authenticated
  using (status <> 'cancelada' and exists (select 1 from public.organizations o where o.id = org_id and o.status = 'aprovada'));
create policy needs_owner_select on public.org_needs for select to authenticated using (private.owns_org(org_id) or private.is_staff());
create policy needs_owner_insert on public.org_needs for insert to authenticated
  with check (private.owns_org(org_id) and status = 'aberta' and pledged_org is null
              and exists (select 1 from public.organizations o where o.id = org_id and o.status = 'aprovada' and private.org_side(o.kind) = 'ong'));
create policy needs_owner_update on public.org_needs for update to authenticated using (private.owns_org(org_id)) with check (private.owns_org(org_id));

-- ---------------------------------------------------------------- acompanhamento pós-adoção
create table public.adoption_checkins (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.adoption_applications(id) on delete cascade,
  day_mark smallint not null check (day_mark in (7,30,90)),
  due_at timestamptz not null,
  emailed_at timestamptz,
  answered_at timestamptz,
  mood text check (mood in ('otimo','bem','dificuldade')),
  message text check (char_length(message) <= 1000),
  photo_path text check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'),
  created_at timestamptz not null default now(),
  unique (application_id, day_mark)
);
alter table public.adoption_checkins enable row level security;
create policy checkins_party_select on public.adoption_checkins for select to authenticated using (private.is_application_party(application_id));

create or replace function private.adoption_checkins_seed()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.status = 'concluido' and old.status is distinct from 'concluido' then
    insert into public.adoption_checkins (application_id, day_mark, due_at)
    select new.id, d, now() + make_interval(days => d) from unnest(array[7,30,90]) d
    on conflict do nothing;
  end if;
  return null;
end $$;
create trigger adoption_checkins_seed after update of status on public.adoption_applications
  for each row execute function private.adoption_checkins_seed();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('checkin-photos', 'checkin-photos', true, 3145728, array['image/webp','image/jpeg','image/png'])
on conflict (id) do nothing;
create policy checkin_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'checkin-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- =============================================================================
-- Caixa de entrada unificada
-- =============================================================================
create or replace function public.central_inbox()
returns table (key text, kind text, title text, subtitle text, image text, status text, priority text,
               last_body text, last_at timestamptz, unread integer, needs_me boolean, sla_due_at timestamptz, extra jsonb)
language sql stable security definer set search_path to '' as $$
  -- conversas da central
  select 'c:' || c.id, c.kind, c.subject,
         case c.kind
           when 'atendimento' then coalesce((select coalesce(p.display_name, p.full_name) from public.profiles p where p.id = c.created_by), 'Atendimento')
           when 'parceria' then coalesce((select o.trade_name from public.organizations o where o.id = case when private.owns_org(c.org_id) then c.partner_org_id else c.org_id end), 'Parceria')
           when 'necessidade' then coalesce((select o.trade_name from public.organizations o where o.id = case when private.owns_org(c.org_id) then c.partner_org_id else c.org_id end), 'Necessidade')
           else coalesce((select o.trade_name from public.organizations o where o.id = c.org_id), (select a.publisher_name from public.animals a where a.id = c.animal_id), 'Convite')
         end,
         coalesce((select ph.storage_path from public.animal_photos ph where ph.animal_id = c.animal_id order by ph.is_cover desc, ph.position limit 1),
                  (select o.logo_url from public.organizations o where o.id = coalesce(c.partner_org_id, c.org_id))),
         c.status, c.priority, c.last_message_preview, c.last_message_at,
         (select count(*)::int from public.conversation_messages mm
           where mm.conversation_id = c.id and mm.sender_id is distinct from auth.uid()
             and mm.created_at > coalesce((select me.last_read_at from public.conversation_members me where me.conversation_id = c.id and me.user_id = auth.uid()), 'epoch'::timestamptz)),
         (c.status in ('aberta','aguardando') and c.kind = 'atendimento' and private.is_staff() and c.first_response_at is null)
           or exists (select 1 from public.conversation_messages mm where mm.conversation_id = c.id and mm.sender_id is distinct from auth.uid()
                        and mm.created_at > coalesce((select me.last_read_at from public.conversation_members me where me.conversation_id = c.id and me.user_id = auth.uid()), 'epoch'::timestamptz)),
         c.sla_due_at,
         jsonb_build_object('topic', c.topic, 'assigned_to', c.assigned_to, 'mine', c.created_by = auth.uid())
    from public.conversations c
   where private.conv_member(c.id) and c.status <> 'arquivada'
  union all
  -- pedidos de adoção (o chat que já existia)
  select 'a:' || ap.id, 'adocao', an.name,
         case when ap.manager_id = auth.uid()
              then coalesce((select coalesce(p.display_name, split_part(p.full_name, ' ', 1)) from public.profiles p where p.id = ap.applicant_id), 'Candidato')
              else coalesce((select o.trade_name from public.organizations o where o.id = an.organization_id), an.publisher_name, 'Responsável') end,
         (select ph.storage_path from public.animal_photos ph where ph.animal_id = an.id order by ph.is_cover desc, ph.position limit 1),
         ap.status::text, 'normal',
         coalesce((select left(m.body, 140) from public.application_messages m where m.application_id = ap.id order by m.created_at desc limit 1), 'Pedido de adoção enviado'),
         greatest(ap.updated_at, coalesce((select max(m.created_at) from public.application_messages m where m.application_id = ap.id), ap.created_at)),
         (select count(*)::int from public.application_messages m where m.application_id = ap.id and m.sender_id <> auth.uid() and m.read_at is null)
           + (select count(*)::int from public.adoption_checkins k where k.application_id = ap.id and ap.applicant_id = auth.uid() and k.due_at <= now() and k.answered_at is null),
         exists (select 1 from public.application_messages m where m.application_id = ap.id and m.sender_id <> auth.uid() and m.read_at is null)
           or (ap.manager_id = auth.uid() and ap.status = 'enviado')
           or exists (select 1 from public.adoption_checkins k where k.application_id = ap.id and ap.applicant_id = auth.uid() and k.due_at <= now() and k.answered_at is null),
         null::timestamptz,
         jsonb_build_object('role', case when ap.manager_id = auth.uid() then 'responsavel' else 'adotante' end, 'animal_slug', an.slug)
    from public.adoption_applications ap join public.animals an on an.id = ap.animal_id
   where auth.uid() in (ap.applicant_id, ap.manager_id) and ap.status not in ('cancelado')
  order by 9 desc
  limit 300
$$;
revoke all on function public.central_inbox() from public, anon;
grant execute on function public.central_inbox() to authenticated;

-- ---------------------------------------------------------------- uma conversa (cabeçalho + cartão vivo + mensagens)
create or replace function public.central_thread(p_key text, p_mark_read boolean default true)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_id uuid := substring(p_key from 3)::uuid;
  v_conv public.conversations%rowtype;
  v_app public.adoption_applications%rowtype;
  v_anchor jsonb := '{}'::jsonb; v_msgs jsonb; v_head jsonb; v_members jsonb;
begin
  if left(p_key, 2) = 'c:' then
    if not private.conv_member(v_id) then raise exception 'Conversa não encontrada.' using errcode = '42501'; end if;
    select * into v_conv from public.conversations where id = v_id;
    if v_conv.animal_id is not null then
      select jsonb_build_object('type','animal','name',a.name,'slug',a.slug,'status',a.status,'city',a.city,'state',a.state,'species',a.species,
             'photo',(select ph.storage_path from public.animal_photos ph where ph.animal_id = a.id order by ph.is_cover desc, ph.position limit 1))
        into v_anchor from public.animals a where a.id = v_conv.animal_id;
    elsif v_conv.need_id is not null then
      select jsonb_build_object('type','need','id',n.id,'title',n.title,'category',n.category,'quantity',n.quantity,'unit',n.unit,'status',n.status,
             'org',(select o.trade_name from public.organizations o where o.id = n.org_id),
             'pledged',(select o.trade_name from public.organizations o where o.id = n.pledged_org),'owner',private.owns_org(n.org_id))
        into v_anchor from public.org_needs n where n.id = v_conv.need_id;
    elsif v_conv.kind = 'atendimento' then
      v_anchor := jsonb_build_object('type','ticket','topic',v_conv.topic,'status',v_conv.status,'priority',v_conv.priority,
        'sla_due_at',v_conv.sla_due_at,'first_response_at',v_conv.first_response_at,'assigned_to',v_conv.assigned_to,
        'assigned_name',(select coalesce(p.display_name,p.full_name) from public.profiles p where p.id = v_conv.assigned_to),
        'staff',private.is_staff(),'created_at',v_conv.created_at);
    elsif v_conv.org_id is not null then
      select jsonb_build_object('type','org','name',o.trade_name,'slug',o.slug,'logo',o.logo_url,'trust',public.org_trust(o.id))
        into v_anchor from public.organizations o where o.id = coalesce(case when private.owns_org(v_conv.org_id) then v_conv.partner_org_id end, v_conv.org_id);
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender',m.sender_id,'mine',m.sender_id = auth.uid(),'kind',m.kind,'body',m.body,'payload',m.payload,'at',m.created_at,
             'name',(select coalesce(p.display_name, split_part(p.full_name,' ',1)) from public.profiles p where p.id = m.sender_id),
             'team',exists (select 1 from public.user_roles r where r.user_id = m.sender_id)) order by m.created_at), '[]'::jsonb)
      into v_msgs from (select * from public.conversation_messages where conversation_id = v_id order by created_at desc limit 300) m;
    select coalesce(jsonb_agg(jsonb_build_object('name',coalesce(p.display_name,split_part(p.full_name,' ',1)),'role',cm.role,'me',cm.user_id = auth.uid())), '[]'::jsonb)
      into v_members from public.conversation_members cm join public.profiles p on p.id = cm.user_id where cm.conversation_id = v_id;
    v_head := jsonb_build_object('key',p_key,'kind',v_conv.kind,'title',v_conv.subject,'status',v_conv.status,'members',v_members,
                                 'can_write', v_conv.status <> 'arquivada');
    if p_mark_read then
      update public.conversation_members set last_read_at = now() where conversation_id = v_id and user_id = auth.uid();
      if not found and private.is_staff() and v_conv.kind = 'atendimento' then
        insert into public.conversation_members (conversation_id, user_id, role, last_read_at) values (v_id, auth.uid(), 'equipe', now()) on conflict do nothing;
      end if;
    end if;
  elsif left(p_key, 2) = 'a:' then
    if not private.is_application_party(v_id) then raise exception 'Pedido não encontrado.' using errcode = '42501'; end if;
    select * into v_app from public.adoption_applications where id = v_id;
    select jsonb_build_object('type','adoption','name',a.name,'slug',a.slug,'status',v_app.status,'animal_status',a.status,'city',a.city,'state',a.state,
           'photo',(select ph.storage_path from public.animal_photos ph where ph.animal_id = a.id order by ph.is_cover desc, ph.position limit 1),
           'role',case when v_app.manager_id = auth.uid() then 'responsavel' else 'adotante' end,'app_id',v_app.id,
           'org',(select jsonb_build_object('name',o.trade_name,'slug',o.slug,'trust',public.org_trust(o.id)) from public.organizations o where o.id = a.organization_id),
           'checkins',(select coalesce(jsonb_agg(jsonb_build_object('id',k.id,'day',k.day_mark,'due_at',k.due_at,'answered_at',k.answered_at,'mood',k.mood,'message',k.message,'photo',k.photo_path) order by k.day_mark), '[]'::jsonb)
                       from public.adoption_checkins k where k.application_id = v_app.id and k.due_at <= now() + interval '1 day'))
      into v_anchor from public.animals a where a.id = v_app.animal_id;
    select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender',m.sender_id,'mine',m.sender_id = auth.uid(),'kind','texto','body',m.body,'at',m.created_at,'read',m.read_at is not null,
             'name',(select coalesce(p.display_name, split_part(p.full_name,' ',1)) from public.profiles p where p.id = m.sender_id)) order by m.created_at), '[]'::jsonb)
      into v_msgs from public.application_messages m where m.application_id = v_id;
    v_head := jsonb_build_object('key',p_key,'kind','adocao','title',v_anchor->>'name','status',v_app.status,
                                 'can_write', v_app.status not in ('cancelado','recusado'));
    if p_mark_read then
      update public.application_messages set read_at = now() where application_id = v_id and sender_id <> auth.uid() and read_at is null;
    end if;
  else
    raise exception 'Conversa inválida.' using errcode = '22023';
  end if;
  return jsonb_build_object('head', v_head, 'anchor', v_anchor, 'messages', v_msgs);
end $$;

-- ---------------------------------------------------------------- enviar mensagem
create or replace function public.central_send(p_key text, p_body text)
returns void language plpgsql security definer set search_path to '' as $$
declare v_id uuid := substring(p_key from 3)::uuid; v_body text := btrim(coalesce(p_body,'')); v_status text;
begin
  if char_length(v_body) = 0 then raise exception 'Escreva uma mensagem.' using errcode = '22023'; end if;
  if char_length(v_body) > 4000 then raise exception 'Mensagem muito longa.' using errcode = '22023'; end if;
  if (select count(*) from public.conversation_messages where sender_id = auth.uid() and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Muitas mensagens em pouco tempo. Aguarde um instante.' using errcode = '54000';
  end if;
  if left(p_key,2) = 'c:' then
    if not private.conv_member(v_id) then raise exception 'Conversa não encontrada.' using errcode = '42501'; end if;
    select status into v_status from public.conversations where id = v_id;
    if v_status = 'arquivada' then raise exception 'Esta conversa foi arquivada.' using errcode = 'check_violation'; end if;
    insert into public.conversation_members (conversation_id, user_id, role) values (v_id, auth.uid(), case when private.is_staff() then 'equipe' else 'membro' end)
      on conflict do nothing;
    insert into public.conversation_messages (conversation_id, sender_id, body) values (v_id, auth.uid(), v_body);
  elsif left(p_key,2) = 'a:' then
    if not private.is_application_party(v_id) then raise exception 'Pedido não encontrado.' using errcode = '42501'; end if;
    insert into public.application_messages (application_id, sender_id, body) values (v_id, auth.uid(), v_body);
  else
    raise exception 'Conversa inválida.' using errcode = '22023';
  end if;
end $$;

-- ---------------------------------------------------------------- abrir atendimento
create or replace function public.central_open_ticket(p_topic text, p_subject text, p_body text)
returns text language plpgsql security definer set search_path to '' as $$
declare v_id uuid; v_prio text; v_sla interval;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.' using errcode = '42501'; end if;
  if (select count(*) from public.conversations where created_by = auth.uid() and kind = 'atendimento' and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Você abriu muitos atendimentos hoje. Responda nos que já estão abertos.' using errcode = '54000';
  end if;
  v_prio := case p_topic when 'denuncia' then 'urgente' when 'privacidade' then 'alta' else 'normal' end;
  v_sla := case v_prio when 'urgente' then interval '4 hours' when 'alta' then interval '24 hours' else interval '48 hours' end;
  insert into public.conversations (kind, subject, topic, priority, created_by, sla_due_at, org_id)
  values ('atendimento', left(btrim(p_subject),140), p_topic, v_prio, auth.uid(), now() + v_sla, private.my_org()) returning id into v_id;
  insert into public.conversation_members (conversation_id, user_id) values (v_id, auth.uid());
  insert into public.conversation_messages (conversation_id, sender_id, kind, body)
  values (v_id, null, 'sistema', 'Atendimento aberto. A equipe responde em até ' ||
          case v_prio when 'urgente' then '4 horas' when 'alta' then '24 horas' else '2 dias úteis' end || '.');
  insert into public.conversation_messages (conversation_id, sender_id, body) values (v_id, auth.uid(), btrim(p_body));
  perform private.notify(r.user_id, 'atendimento', 'Novo atendimento (' || v_prio || '): ' || left(btrim(p_subject), 100), left(btrim(p_body), 140), '/central?c=c:' || v_id::text)
     from (select distinct user_id from public.user_roles where role in ('admin','moderador')) r;
  return 'c:' || v_id;
end $$;

-- ---------------------------------------------------------------- equipe: atualizar atendimento
create or replace function public.central_ticket_update(p_key text, p_status text default null, p_priority text default null, p_assign_me boolean default null)
returns void language plpgsql security definer set search_path to '' as $$
declare v_id uuid := substring(p_key from 3)::uuid; v_conv public.conversations%rowtype; v_txt text[] := '{}';
  v_name text := (select coalesce(p.display_name, split_part(p.full_name,' ',1)) from public.profiles p where p.id = auth.uid());
begin
  if not private.is_staff() then raise exception 'Só a equipe.' using errcode = '42501'; end if;
  select * into v_conv from public.conversations where id = v_id and kind = 'atendimento';
  if not found then raise exception 'Atendimento não encontrado.' using errcode = 'P0002'; end if;
  if p_status is not null and p_status <> v_conv.status then
    update public.conversations set status = p_status, resolved_at = case when p_status = 'resolvida' then now() end where id = v_id;
    v_txt := v_txt || ('Status: ' || case p_status when 'aberta' then 'aberto' when 'aguardando' then 'aguardando resposta' when 'resolvida' then 'resolvido' else 'arquivado' end);
  end if;
  if p_priority is not null and p_priority <> v_conv.priority then
    update public.conversations set priority = p_priority where id = v_id;
    v_txt := v_txt || ('Prioridade: ' || p_priority);
  end if;
  if p_assign_me then
    update public.conversations set assigned_to = auth.uid() where id = v_id;
    insert into public.conversation_members (conversation_id, user_id, role) values (v_id, auth.uid(), 'equipe') on conflict do nothing;
    v_txt := v_txt || (coalesce(v_name,'A equipe') || ' assumiu este atendimento');
  end if;
  if array_length(v_txt,1) > 0 then
    insert into public.conversation_messages (conversation_id, sender_id, kind, body) values (v_id, null, 'sistema', array_to_string(v_txt, ' · '));
  end if;
end $$;

-- ---------------------------------------------------------------- parcerias entre ONG e empresa
create or replace function public.central_open_partnership(p_target_org uuid, p_subject text, p_body text)
returns text language plpgsql security definer set search_path to '' as $$
declare v_me uuid := private.my_org(); v_target public.organizations%rowtype; v_id uuid;
begin
  if v_me is null then raise exception 'Só organizações aprovadas podem propor parcerias.' using errcode = '42501'; end if;
  select * into v_target from public.organizations where id = p_target_org and status = 'aprovada';
  if not found or v_target.id = v_me then raise exception 'Organização não encontrada.' using errcode = 'P0002'; end if;
  if private.org_side(v_target.kind) = private.my_org_side() then raise exception 'Parcerias ligam uma ONG a uma empresa.' using errcode = '22023'; end if;
  select c.id into v_id from public.conversations c where c.kind = 'parceria' and c.status <> 'arquivada'
     and ((c.org_id = v_me and c.partner_org_id = p_target_org) or (c.org_id = p_target_org and c.partner_org_id = v_me)) limit 1;
  if v_id is null then
    insert into public.conversations (kind, subject, org_id, partner_org_id, created_by) values ('parceria', left(btrim(p_subject),140), v_me, p_target_org, auth.uid()) returning id into v_id;
    insert into public.conversation_members (conversation_id, user_id) values (v_id, auth.uid()), (v_id, v_target.owner_id) on conflict do nothing;
    insert into public.conversation_messages (conversation_id, sender_id, kind, body)
    values (v_id, null, 'sistema', 'Proposta de parceria entre ' || (select trade_name from public.organizations where id = v_me) || ' e ' || v_target.trade_name || '.');
  end if;
  insert into public.conversation_messages (conversation_id, sender_id, body) values (v_id, auth.uid(), btrim(p_body));
  return 'c:' || v_id;
end $$;

-- lista de organizações do outro lado (para propor parceria)
create or replace function public.central_partner_directory(p_state text default null)
returns table (id uuid, name text, kind public.org_kind, city text, state character(2), logo text, slug text)
language sql stable security definer set search_path to '' as $$
  select o.id, o.trade_name, o.kind, o.city, o.state, o.logo_url, o.slug from public.organizations o
   where o.status = 'aprovada' and private.my_org() is not null and o.id <> private.my_org()
     and private.org_side(o.kind) <> private.my_org_side()
     and (p_state is null or o.state = p_state)
   order by (o.state = (select x.state from public.organizations x where x.id = private.my_org())) desc nulls last, o.trade_name
   limit 200
$$;

-- ---------------------------------------------------------------- adoção ao contrário: lares disponíveis
create or replace function public.homes_search(p_state text default null, p_species text default null)
returns table (public_id uuid, first_name text, city text, state character(2), species public.species[], sizes public.animal_size[],
               ages public.age_group[], housing public.housing_type, has_yard boolean, window_screens boolean, kids boolean,
               other_pets text, hours_alone smallint, about text, updated_at timestamptz, invited boolean)
language plpgsql stable security definer set search_path to '' as $$
begin
  if private.my_org_side() is distinct from 'ong' then raise exception 'Disponível para ONGs e protetores aprovados.' using errcode = '42501'; end if;
  return query
  select h.public_id, split_part(coalesce(p.display_name, p.full_name), ' ', 1), h.city, h.state, h.species, h.sizes, h.ages, h.housing,
         h.has_yard, h.window_screens, h.kids, h.other_pets, h.hours_alone, h.about, h.updated_at,
         exists (select 1 from public.conversations c join public.conversation_members cm on cm.conversation_id = c.id and cm.user_id = h.user_id
                  where c.kind = 'convite' and c.created_by = auth.uid() and c.created_at > now() - interval '30 days')
    from public.home_profiles h join public.profiles p on p.id = h.user_id
   where h.active and h.user_id <> auth.uid()
     and (p_state is null or h.state = p_state)
     and (p_species is null or p_species::public.species = any(h.species))
   order by h.updated_at desc limit 100;
end $$;

create or replace function public.central_invite(p_home uuid, p_animal uuid, p_body text)
returns text language plpgsql security definer set search_path to '' as $$
declare v_user uuid; v_an public.animals%rowtype; v_id uuid;
begin
  if private.my_org_side() is distinct from 'ong' then raise exception 'Disponível para ONGs e protetores aprovados.' using errcode = '42501'; end if;
  select user_id into v_user from public.home_profiles where public_id = p_home and active;
  if v_user is null then raise exception 'Este lar não está mais disponível.' using errcode = 'P0002'; end if;
  select * into v_an from public.animals where id = p_animal and owner_id = auth.uid() and status = 'disponivel';
  if not found then raise exception 'Escolha um animal disponível que você publicou.' using errcode = '22023'; end if;
  if (select count(*) from public.conversations where created_by = auth.uid() and kind = 'convite' and created_at > now() - interval '1 day') >= 15 then
    raise exception 'Limite de 15 convites por dia.' using errcode = '54000';
  end if;
  insert into public.conversations (kind, subject, org_id, animal_id, created_by)
  values ('convite', 'Convite para conhecer ' || v_an.name, private.my_org(), v_an.id, auth.uid()) returning id into v_id;
  insert into public.conversation_members (conversation_id, user_id) values (v_id, auth.uid()), (v_id, v_user);
  insert into public.conversation_messages (conversation_id, sender_id, kind, body, payload)
  values (v_id, null, 'cartao', 'Seu perfil de lar combinou com ' || v_an.name || '.', jsonb_build_object('animal_slug', v_an.slug));
  insert into public.conversation_messages (conversation_id, sender_id, body) values (v_id, auth.uid(), btrim(p_body));
  return 'c:' || v_id;
end $$;

create or replace function public.central_close(p_key text)
returns void language plpgsql security definer set search_path to '' as $$
declare v_id uuid := substring(p_key from 3)::uuid;
begin
  if left(p_key,2) <> 'c:' or not private.conv_member(v_id) then raise exception 'Conversa não encontrada.' using errcode = '42501'; end if;
  update public.conversations set status = 'arquivada', resolved_at = coalesce(resolved_at, now()) where id = v_id;
  insert into public.conversation_messages (conversation_id, sender_id, kind, body)
  values (v_id, null, 'sistema', coalesce((select coalesce(p.display_name, split_part(p.full_name,' ',1)) from public.profiles p where p.id = auth.uid()), 'Alguém') || ' encerrou esta conversa.');
end $$;

-- ---------------------------------------------------------------- necessidades: empresa assume
create or replace function public.central_need_pledge(p_need uuid, p_body text)
returns text language plpgsql security definer set search_path to '' as $$
declare v_me uuid := private.my_org(); v_need public.org_needs%rowtype; v_owner uuid; v_id uuid;
begin
  if private.my_org_side() is distinct from 'empresa' then raise exception 'Disponível para empresas parceiras aprovadas.' using errcode = '42501'; end if;
  select * into v_need from public.org_needs where id = p_need for update;
  if not found or v_need.status <> 'aberta' then raise exception 'Esta necessidade já foi assumida ou encerrada.' using errcode = 'P0002'; end if;
  update public.org_needs set status = 'assumida', pledged_org = v_me, pledged_at = now(), updated_at = now() where id = p_need;
  select owner_id into v_owner from public.organizations where id = v_need.org_id;
  insert into public.conversations (kind, subject, org_id, partner_org_id, need_id, created_by)
  values ('necessidade', v_need.title, v_need.org_id, v_me, p_need, auth.uid()) returning id into v_id;
  insert into public.conversation_members (conversation_id, user_id) values (v_id, auth.uid()), (v_id, v_owner) on conflict do nothing;
  insert into public.conversation_messages (conversation_id, sender_id, kind, body)
  values (v_id, null, 'sistema', (select trade_name from public.organizations where id = v_me) || ' assumiu esta necessidade. Combinem a entrega por aqui.');
  if btrim(coalesce(p_body,'')) <> '' then
    insert into public.conversation_messages (conversation_id, sender_id, body) values (v_id, auth.uid(), btrim(p_body));
  end if;
  return 'c:' || v_id;
end $$;

create or replace function public.central_need_done(p_need uuid, p_proof text)
returns void language plpgsql security definer set search_path to '' as $$
declare v_conv uuid;
begin
  update public.org_needs set status = 'concluida', fulfilled_at = now(), proof_note = left(btrim(coalesce(p_proof,'')),400), updated_at = now()
   where id = p_need and private.owns_org(org_id) and status = 'assumida';
  if not found then raise exception 'Só a ONG dona da necessidade confirma o recebimento.' using errcode = '42501'; end if;
  select id into v_conv from public.conversations where need_id = p_need order by created_at desc limit 1;
  if v_conv is not null then
    insert into public.conversation_messages (conversation_id, sender_id, kind, body)
    values (v_conv, null, 'sistema', 'Recebimento confirmado pela ONG. Obrigado por cuidar junto!');
    update public.conversations set status = 'resolvida', resolved_at = now() where id = v_conv;
  end if;
end $$;

-- ---------------------------------------------------------------- acompanhamento: adotante responde
create or replace function public.central_checkin_answer(p_checkin uuid, p_mood text, p_message text, p_photo text)
returns void language plpgsql security definer set search_path to '' as $$
declare v_k public.adoption_checkins%rowtype; v_app public.adoption_applications%rowtype; v_name text;
begin
  select * into v_k from public.adoption_checkins where id = p_checkin;
  select * into v_app from public.adoption_applications where id = v_k.application_id;
  if v_app.applicant_id is distinct from auth.uid() then raise exception 'Acompanhamento não encontrado.' using errcode = '42501'; end if;
  if p_photo is not null and p_photo !~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$') then raise exception 'Foto inválida.' using errcode = '22023'; end if;
  update public.adoption_checkins set answered_at = now(), mood = p_mood, message = left(btrim(coalesce(p_message,'')),1000), photo_path = p_photo where id = p_checkin;
  select name into v_name from public.animals where id = v_app.animal_id;
  perform private.notify(v_app.manager_id, 'acompanhamento', 'Notícias de ' || v_name || ' (' || v_k.day_mark || ' dias)',
    case p_mood when 'dificuldade' then 'A família relatou uma dificuldade. Vale conversar.' else 'A família mandou notícias.' end, '/central?c=a:' || v_app.id::text);
end $$;

-- ---------------------------------------------------------------- comunicados
create or replace function public.central_announce(p_audience text, p_state text, p_title text, p_body text, p_link text, p_email boolean)
returns uuid language plpgsql security definer set search_path to '' as $$
declare v_id uuid;
begin
  if not private.is_staff() then raise exception 'Só a equipe publica comunicados.' using errcode = '42501'; end if;
  insert into public.announcements (audience, state, title, body, link, send_email, created_by)
  values (p_audience, nullif(upper(btrim(coalesce(p_state,''))),''), btrim(p_title), btrim(p_body), nullif(btrim(coalesce(p_link,'')),''), coalesce(p_email,false), auth.uid())
  returning id into v_id;
  if coalesce(p_email,false) then perform private.central_emails_call('comunicado&id=' || v_id::text); end if;
  return v_id;
end $$;

create or replace function public.central_announcements()
returns table (id uuid, audience text, state character(2), title text, body text, link text, created_at timestamptz, read boolean)
language sql stable security definer set search_path to '' as $$
  select a.id, a.audience, a.state, a.title, a.body, a.link, a.created_at,
         exists (select 1 from public.announcement_reads r where r.announcement_id = a.id and r.user_id = auth.uid())
    from public.announcements a where private.announcement_visible(a) order by a.created_at desc limit 50
$$;

create or replace function public.central_announcements_read()
returns void language sql security definer set search_path to '' as $$
  insert into public.announcement_reads (announcement_id, user_id)
  select a.id, auth.uid() from public.announcements a where private.announcement_visible(a)
  on conflict do nothing
$$;

-- ---------------------------------------------------------------- índice de confiança (público)
create or replace function public.org_trust(p_org uuid)
returns jsonb language sql stable security definer set search_path to '' as $$
  with o as (select * from public.organizations where id = p_org and status = 'aprovada'),
  apps as (
    select ap.*, (select min(m.created_at) from public.application_messages m where m.application_id = ap.id and m.sender_id = ap.manager_id) first_reply
      from public.adoption_applications ap join public.animals an on an.id = ap.animal_id
     where an.organization_id = p_org and ap.created_at > now() - interval '365 days'),
  k as (select k.* from public.adoption_checkins k join apps on apps.id = k.application_id where k.due_at <= now()),
  m as (
    select count(*) n,
           percentile_cont(0.5) within group (order by extract(epoch from (coalesce(first_reply, decided_at) - created_at)) / 3600)
             filter (where coalesce(first_reply, decided_at) is not null) resp_h,
           count(*) filter (where status = 'concluido') done,
           count(*) filter (where status in ('concluido','recusado','aprovado')) decided
      from apps),
  sc as (
    select m.n, m.resp_h, m.done, m.decided,
           (select count(*) from k) k_due, (select count(*) from k where answered_at is not null) k_ok,
           (select count(*) from public.org_needs n where n.org_id = p_org and n.status = 'concluida') needs_done,
           extract(epoch from (now() - coalesce((select partner_since from o), (select created_at from o)))) / 2592000 months,
           ((select description from o) is not null)::int + ((select logo_url from o) is not null)::int + ((select instagram from o) is not null)::int
             + ((select pix_key from o) is not null)::int + ((select city from o) is not null)::int profile
      from m)
  select case when not exists (select 1 from o) then null else jsonb_build_object(
    'score', round(least(100,
        25 * case when sc.resp_h is null then 0.5 when sc.resp_h <= 24 then 1 when sc.resp_h <= 72 then 0.7 when sc.resp_h <= 168 then 0.4 else 0.1 end
      + 25 * case when sc.decided = 0 then 0.5 else sc.done::numeric / sc.decided end
      + 20 * case when sc.k_due = 0 then 0.5 else sc.k_ok::numeric / sc.k_due end
      + 15 * sc.profile / 5.0
      + 10 * least(1, sc.months / 12)
      + 5 * least(1, sc.needs_done / 3.0)))::int,
    'level', case when sc.n < 3 then 'em_formacao' end,
    'response_hours', round(sc.resp_h::numeric, 1),
    'adoptions', sc.done, 'applications', sc.n,
    'followups_due', sc.k_due, 'followups_done', sc.k_ok,
    'needs_done', sc.needs_done, 'months', floor(sc.months)) end
  from sc
$$;
grant execute on function public.org_trust(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- extrato mensal da organização
create or replace function public.org_statement(p_org uuid, p_month date default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare a date := date_trunc('month', coalesce(p_month, (now() at time zone 'America/Sao_Paulo')::date))::date;
        b date := (a + interval '1 month')::date;
        ta timestamptz := a::timestamp at time zone 'America/Sao_Paulo'; tb timestamptz := b::timestamp at time zone 'America/Sao_Paulo';
begin
  if not (private.owns_org(p_org) or private.is_staff()) then raise exception 'Extrato disponível só para a própria organização.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'month', a,
    'animais_publicados', (select count(*) from public.animals where organization_id = p_org and approved_at >= ta and approved_at < tb),
    'adocoes', (select count(*) from public.animals where organization_id = p_org and adopted_at >= ta and adopted_at < tb),
    'dias_ate_adocao', (select round(avg(extract(epoch from adopted_at - approved_at) / 86400)::numeric, 1) from public.animals where organization_id = p_org and adopted_at >= ta and adopted_at < tb and approved_at is not null),
    'pedidos', (select count(*) from public.adoption_applications ap join public.animals an on an.id = ap.animal_id where an.organization_id = p_org and ap.created_at >= ta and ap.created_at < tb),
    'disponiveis', (select count(*) from public.animals where organization_id = p_org and status = 'disponivel'),
    'acompanhamentos', (select count(*) from public.adoption_checkins k join public.adoption_applications ap on ap.id = k.application_id join public.animals an on an.id = ap.animal_id
                         where an.organization_id = p_org and k.answered_at >= ta and k.answered_at < tb),
    'necessidades_atendidas', (select count(*) from public.org_needs where org_id = p_org and fulfilled_at >= ta and fulfilled_at < tb),
    'necessidades_abertas', (select count(*) from public.org_needs where org_id = p_org and status in ('aberta','assumida')),
    'confianca', public.org_trust(p_org));
end $$;

-- ---------------------------------------------------------------- linha do tempo da organização
create or replace function public.org_timeline(p_org uuid)
returns table (at timestamptz, kind text, label text, link text)
language plpgsql stable security definer set search_path to '' as $$
begin
  if not (private.owns_org(p_org) or private.is_staff()) then raise exception 'Sem acesso.' using errcode = '42501'; end if;
  return query
  select * from (
    select o.created_at, 'cadastro'::text, 'Cadastro enviado: ' || o.trade_name, null::text from public.organizations o where o.id = p_org
    union all select o.reviewed_at, 'verificacao', 'Verificação: ' || o.status::text, null from public.organizations o where o.id = p_org and o.reviewed_at is not null
    union all select a.approved_at, 'animal', a.name || ' publicado', '/adote/' || a.slug from public.animals a where a.organization_id = p_org and a.approved_at is not null
    union all select a.adopted_at, 'adocao', a.name || ' foi adotado', '/adote/' || a.slug from public.animals a where a.organization_id = p_org and a.adopted_at is not null
    union all select e.created_at, 'evento', 'Evento: ' || e.title, '/eventos/' || e.slug from public.events e where e.organization_id = p_org
    union all select n.created_at, 'necessidade', 'Necessidade aberta: ' || n.title, null from public.org_needs n where n.org_id = p_org
    union all select n.fulfilled_at, 'necessidade', 'Necessidade atendida: ' || n.title, null from public.org_needs n where n.org_id = p_org and n.fulfilled_at is not null
    union all select c.created_at, 'conversa', 'Conversa: ' || c.subject, null from public.conversations c where (c.org_id = p_org or c.partner_org_id = p_org)
  ) t(at, kind, label, link) where t.at is not null order by 1 desc limit 120;
end $$;

-- ---------------------------------------------------------------- e-mails da central (lembretes, acompanhamentos, comunicados)
create or replace function private.central_emails_call(p_action text)
returns void language plpgsql security definer set search_path to '' as $$
begin
  perform net.http_post(
    url := 'https://phfeodwytcvrnesythiv.supabase.co/functions/v1/central-emails?acao=' || p_action,
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name = 'emails_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function private.central_emails_call(text) from public, anon, authenticated;

-- dados para os e-mails (só a chave de serviço)
create or replace function public.central_email_unread()
returns table (user_id uuid, email text, name text, threads integer, preview text)
language sql stable security definer set search_path to '' as $$
  with u as (
    select cm.user_id, c.subject s, c.last_message_at t from public.conversation_members cm join public.conversations c on c.id = cm.conversation_id
     where c.status <> 'arquivada' and c.last_message_at > now() - interval '48 hours'
       and c.last_message_at < now() - interval '2 hours' and c.last_message_at > coalesce(cm.last_read_at, 'epoch'::timestamptz)
       and exists (select 1 from public.conversation_messages m where m.conversation_id = c.id and m.created_at = c.last_message_at and m.sender_id is distinct from cm.user_id)
    union all
    select case when m.sender_id = ap.manager_id then ap.applicant_id else ap.manager_id end, 'Pedido de adoção: ' || an.name, m.created_at
      from public.application_messages m join public.adoption_applications ap on ap.id = m.application_id join public.animals an on an.id = ap.animal_id
     where m.read_at is null and m.created_at > now() - interval '48 hours' and m.created_at < now() - interval '2 hours')
  select u.user_id, p.email::text, split_part(coalesce(p.display_name, p.full_name),' ',1), count(distinct u.s)::int, (array_agg(u.s order by u.t desc))[1]
    from u join public.profiles p on p.id = u.user_id
   where p.email is not null
     and not exists (select 1 from public.email_log l where l.user_id = u.user_id and l.kind = 'lembrete' and l.created_at > now() - interval '20 hours')
   group by u.user_id, p.email, p.display_name, p.full_name
$$;

create or replace function public.central_email_checkins()
returns table (checkin_id uuid, email text, name text, animal text, day_mark smallint, app_id uuid)
language sql stable security definer set search_path to '' as $$
  select k.id, p.email::text, split_part(coalesce(p.display_name, p.full_name),' ',1), an.name, k.day_mark, ap.id
    from public.adoption_checkins k join public.adoption_applications ap on ap.id = k.application_id
    join public.animals an on an.id = ap.animal_id join public.profiles p on p.id = ap.applicant_id
   where k.due_at <= now() and k.emailed_at is null and k.answered_at is null and p.email is not null
$$;

create or replace function public.central_email_audience(p_announcement uuid)
returns table (user_id uuid, email text, name text)
language sql stable security definer set search_path to '' as $$
  with a as (select * from public.announcements where id = p_announcement),
  mk as (select distinct on (c.user_id) c.user_id, c.granted from public.consents c where c.consent_type = 'marketing' order by c.user_id, c.created_at desc)
  select p.id, p.email::text, split_part(coalesce(p.display_name, p.full_name),' ',1)
    from public.profiles p, a
   where p.email is not null and (a.state is null or p.state = a.state)
     and case a.audience
       when 'ongs' then exists (select 1 from public.organizations o where o.owner_id = p.id and o.status = 'aprovada' and private.org_side(o.kind) = 'ong')
       when 'empresas' then exists (select 1 from public.organizations o where o.owner_id = p.id and o.status = 'aprovada' and private.org_side(o.kind) = 'empresa')
       when 'pessoas' then p.account_type = 'pessoa' and exists (select 1 from mk where mk.user_id = p.id and mk.granted)
       else exists (select 1 from mk where mk.user_id = p.id and mk.granted) end
$$;

do $$ declare f text; begin
  foreach f in array array['central_email_unread()','central_email_checkins()','central_email_audience(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['central_thread(text, boolean)','central_send(text, text)','central_open_ticket(text, text, text)','central_ticket_update(text, text, text, boolean)',
    'central_open_partnership(uuid, text, text)','central_partner_directory(text)','homes_search(text, text)','central_invite(uuid, uuid, text)','central_close(text)',
    'central_need_pledge(uuid, text)','central_need_done(uuid, text)','central_checkin_answer(uuid, text, text, text)','central_announce(text, text, text, text, text, boolean)',
    'central_announcements()','central_announcements_read()','org_statement(uuid, date)','org_timeline(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

select cron.unschedule(jobname) from cron.job where jobname in ('central-lembretes','central-acompanhamentos');
select cron.schedule('central-lembretes', '0 21 * * *', $$select private.central_emails_call('lembretes')$$);        -- 18h Brasília
select cron.schedule('central-acompanhamentos', '0 13 * * *', $$select private.central_emails_call('acompanhamentos')$$); -- 10h Brasília

-- Mensagens criadas na mesma transação mantêm a ordem
alter table public.conversation_messages alter column created_at set default clock_timestamp();
