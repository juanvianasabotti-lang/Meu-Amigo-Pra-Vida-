-- Anúncios da equipe podem usar fotos publicadas junto com o site
-- (/assets/img/anuncios/...), além das enviadas ao Storage.
-- Só vale para animais com posted_by_team = true; o restante segue exigindo
-- a pasta do dono do anúncio.
create or replace function private.animal_photos_guard()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_owner uuid;
  v_team boolean;
  v_count int;
begin
  select a.owner_id, a.posted_by_team into v_owner, v_team from public.animals a where a.id = new.animal_id;
  if v_owner is null then
    raise exception 'Animal não encontrado.' using errcode = 'foreign_key_violation';
  end if;
  if not (
       new.storage_path like v_owner::text || '/' || new.animal_id::text || '/%'
       or (coalesce(v_team, false) and new.storage_path ~ '^/assets/img/anuncios/[a-z0-9][a-z0-9-]*\.(webp|jpg|png)$')
     ) then
    raise exception 'Caminho de arquivo inválido.' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    select count(*) into v_count from public.animal_photos p where p.animal_id = new.animal_id;
    if v_count >= 8 then
      raise exception 'Máximo de 8 fotos por animal.' using errcode = 'check_violation';
    end if;
  elsif new.animal_id <> old.animal_id or new.storage_path <> old.storage_path then
    raise exception 'Campo não pode ser alterado.' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
