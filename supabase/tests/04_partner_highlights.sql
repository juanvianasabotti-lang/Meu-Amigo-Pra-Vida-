-- Testes: parceiros em destaque (rodar depois de 03).
\set ON_ERROR_STOP 1
set client_min_messages = notice;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{"role":"anon"}', false); execute 'set role anon'; end $$;
create or replace function pg_temp.expect_error(p_sql text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then raise notice 'OK (bloqueado) % -> %', p_label, sqlerrm; return; end;
  raise exception 'FALHA: deveria ter sido bloqueado: %', p_label; end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- moderador cadastra
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
insert into public.partner_highlights (name, headline, images, whatsapp, instagram)
values (' Rebeca Tondi ', 'Consultoria comportamental', array['/assets/img/parceiros/rebeca-1.webp'], '(11) 94474-6997', '@rebeca');
select pg_temp.expect_error($$insert into public.partner_highlights (name, images) values ('Imagem externa', array['https://evil.example/x.png'])$$, 'imagem de fora');
insert into public.partner_highlights (name, images, active) values ('Oculto', array['/assets/img/parceiros/x.webp'], false);
reset role;
do $$ declare r record; begin
  select * into r from public.partner_highlights where name = 'Rebeca Tondi';
  assert r.whatsapp = '11944746997' and r.instagram = 'rebeca' and r.created_by = '00000000-0000-0000-0000-0000000000f1', 'normalizado';
  raise notice 'OK equipe cadastra parceiro';
end $$;

-- visitante vê só ativos e não altera
select pg_temp.as_anon();
do $$ begin
  assert (select count(*) from public.partner_highlights) = 1, 'anon vê só ativos';
  raise notice 'OK visitante vê só ativos';
end $$;
select pg_temp.expect_error($$insert into public.partner_highlights (name, images) values ('Anon', array['/assets/img/parceiros/a.webp'])$$, 'anon cria');
reset role;

-- usuário comum não cria nem remove
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect_error($$insert into public.partner_highlights (name, images) values ('Comum', array['/assets/img/parceiros/a.webp'])$$, 'comum cria');
delete from public.partner_highlights;  -- RLS: nada acontece
reset role;
do $$ begin assert (select count(*) from public.partner_highlights) = 2, 'comum não remove'; raise notice 'OK comum não mexe'; end $$;

-- admin remove
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.partner_highlights where name = 'Oculto';
reset role;
do $$ begin assert (select count(*) from public.partner_highlights) = 1, 'admin removeu'; raise notice 'OK admin remove'; end $$;
select 'TESTES DE PARCEIROS PASSARAM' as resultado;
