-- Lista de fundadores dos planos (pré-lançamento): mede a procura antes da primeira cobrança.
create table public.plan_interest (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  audience text not null check (audience in ('ong','empresa')),
  plan text not null check (plan in ('cuidar','instituicao','destaque','impacto','padrinho','padrinho_plus','cota_bairro','ainda_nao_sei')),
  org_name text not null check (char_length(org_name) between 2 and 120),
  contact_name text not null check (char_length(contact_name) between 2 and 120),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 200),
  phone text check (char_length(phone) <= 20),
  city text check (char_length(city) <= 80),
  state text check (char_length(state) = 2),
  note text check (char_length(note) <= 500),
  user_id uuid references auth.users(id) on delete set null,
  org_id uuid references public.organizations(id) on delete set null,
  founder boolean not null default false,
  status text not null default 'novo' check (status in ('novo','contatado','convertido','desistiu'))
);
create unique index plan_interest_email_audience on public.plan_interest (lower(email), audience);
alter table public.plan_interest enable row level security;
create policy plan_interest_staff on public.plan_interest for all to authenticated using (private.is_team()) with check (private.is_team());

-- Entrar na lista (anônimo ou logado). Os 30 primeiros de cada lado viram fundadores.
create or replace function public.plan_interest_join(
  p_audience text, p_plan text, p_org_name text, p_contact_name text, p_email text,
  p_phone text default null, p_city text default null, p_state text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_id uuid; v_founder boolean; v_pos int; v_uid uuid := auth.uid(); v_org uuid; r record;
begin
  if p_audience not in ('ong','empresa') then raise exception 'Escolha ONG ou empresa.'; end if;
  if (select count(*) from public.plan_interest where created_at > now() - interval '1 hour') > 200 then
    raise exception 'Muitos cadastros agora. Tente de novo em alguns minutos.';
  end if;
  if exists (select 1 from public.plan_interest where lower(email) = lower(trim(p_email)) and audience = p_audience) then
    select founder into v_founder from public.plan_interest where lower(email) = lower(trim(p_email)) and audience = p_audience;
    return jsonb_build_object('already', true, 'founder', v_founder);
  end if;
  if v_uid is not null then
    select id into v_org from public.organizations where owner_id = v_uid order by created_at limit 1;
  end if;
  v_founder := (select count(*) from public.plan_interest where audience = p_audience and founder) < 30;
  insert into public.plan_interest (audience, plan, org_name, contact_name, email, phone, city, state, note, user_id, org_id, founder)
  values (p_audience, coalesce(nullif(p_plan,''),'ainda_nao_sei'), trim(p_org_name), trim(p_contact_name), lower(trim(p_email)),
          nullif(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), ''), nullif(trim(coalesce(p_city,'')), ''),
          nullif(upper(trim(coalesce(p_state,''))), ''), nullif(trim(coalesce(p_note,'')), ''), v_uid, v_org, v_founder)
  returning id into v_id;
  select count(*) into v_pos from public.plan_interest where audience = p_audience and founder;
  for r in select ur.user_id from public.user_roles ur where ur.role = 'admin' loop
    perform private.notify(r.user_id, 'sistema', 'Nova entrada na lista de planos',
      trim(p_org_name) || ' (' || case p_audience when 'ong' then 'ONG' else 'empresa' end || ') quer o plano ' || coalesce(nullif(p_plan,''),'ainda_nao_sei'), '/equipe#metas');
  end loop;
  return jsonb_build_object('ok', true, 'founder', v_founder, 'position', case when v_founder then v_pos end);
end $$;
revoke all on function public.plan_interest_join(text,text,text,text,text,text,text,text,text) from public;
grant execute on function public.plan_interest_join(text,text,text,text,text,text,text,text,text) to anon, authenticated;

-- Vagas de fundador ainda livres (público, só números).
create or replace function public.plan_founder_spots()
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'ong', greatest(0, 30 - (select count(*) from public.plan_interest where audience = 'ong' and founder)),
    'empresa', greatest(0, 30 - (select count(*) from public.plan_interest where audience = 'empresa' and founder)));
$$;
grant execute on function public.plan_founder_spots() to anon, authenticated;
