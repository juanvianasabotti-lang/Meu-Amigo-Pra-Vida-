-- =============================================================================
-- 0016 · Profissionais e serviços parceiros (página Parceiros)
-- =============================================================================
-- Cartões com imagens (cartaz, tabela de serviços) e contato de parceiros que a
-- própria equipe divulga. Visitantes veem os ativos; admins e moderadores
-- adicionam, editam e removem.
-- =============================================================================

create table public.partner_highlights (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 2 and 120),
  headline    text check (headline is null or char_length(headline) <= 160),
  description text check (description is null or char_length(description) <= 1500),
  images      text[] not null default '{}' check (cardinality(images) between 1 and 6),
  whatsapp    text check (whatsapp is null or public.is_valid_phone(whatsapp)),
  instagram   text check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  website     text check (website is null or (char_length(website) <= 300 and website ~* '^https://')),
  region      text check (region is null or char_length(region) <= 120),
  sort_order  int not null default 0,
  active      boolean not null default true,
  created_by  uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index partner_highlights_order_idx on public.partner_highlights (active, sort_order, created_at);

create or replace function private.partner_highlights_guard()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_img text;
begin
  new.name := btrim(new.name);
  if new.whatsapp is not null then new.whatsapp := nullif(regexp_replace(new.whatsapp, '\D', '', 'g'), ''); end if;
  if new.instagram is not null then new.instagram := nullif(ltrim(btrim(new.instagram), '@'), ''); end if;
  -- só imagens do próprio site ou do armazenamento de parceiros
  foreach v_img in array new.images loop
    if v_img !~ '^/assets/img/parceiros/[a-z0-9._-]+$'
       and v_img !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/partner-media/[A-Za-z0-9/._-]+$' then
      raise exception 'Imagem inválida.' using errcode = 'check_violation';
    end if;
  end loop;
  if tg_op = 'UPDATE' then new.created_by := old.created_by; new.created_at := old.created_at; end if;
  return new;
end $$;

create trigger partner_highlights_guard before insert or update on public.partner_highlights
  for each row execute function private.partner_highlights_guard();
create trigger partner_highlights_updated_at before update on public.partner_highlights
  for each row execute function private.set_updated_at();

alter table public.partner_highlights enable row level security;
grant select on public.partner_highlights to anon, authenticated;
grant insert, update, delete on public.partner_highlights to authenticated;

create policy "parceiros destaque: ativos são públicos" on public.partner_highlights for select to anon, authenticated
  using (active or (select private.is_staff()));
create policy "parceiros destaque: equipe cria" on public.partner_highlights for insert to authenticated
  with check ((select private.is_staff()));
create policy "parceiros destaque: equipe edita" on public.partner_highlights for update to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "parceiros destaque: equipe remove" on public.partner_highlights for delete to authenticated
  using ((select private.is_staff()));

-- Imagens enviadas pelo painel
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('partner-media', 'partner-media', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy "storage: equipe gerencia parceiros" on storage.objects for all to authenticated
  using (bucket_id = 'partner-media' and (select private.is_staff()))
  with check (bucket_id = 'partner-media' and (select private.is_staff()));
