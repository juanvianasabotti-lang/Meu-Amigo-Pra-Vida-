-- =============================================================================
-- E-mails automáticos (Resend): preferências, descadastro, metas, métricas
-- de saída do site, relatório semanal e agendamentos (pg_cron + pg_net).
-- =============================================================================

create extension if not exists pg_cron;

-- ---------------------------------------------------------------------------
-- Preferências de e-mail por pessoa (resumo semanal de animais)
-- ---------------------------------------------------------------------------
create table if not exists public.email_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  digest boolean not null default true,
  species public.species[] not null default array['cao','gato']::public.species[],
  state character(2),
  unsubscribe_token uuid not null default gen_random_uuid() unique,
  updated_at timestamptz not null default now()
);
comment on table public.email_prefs is 'Preferências do resumo semanal de animais. Envio só para quem deu consentimento de marketing.';
alter table public.email_prefs enable row level security;
create policy email_prefs_own_select on public.email_prefs for select to authenticated using (user_id = auth.uid());
create policy email_prefs_own_insert on public.email_prefs for insert to authenticated with check (user_id = auth.uid());
create policy email_prefs_own_update on public.email_prefs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Registro de envios (sem conteúdo do e-mail)
-- ---------------------------------------------------------------------------
create table if not exists public.email_log (
  id bigint generated always as identity primary key,
  kind text not null,
  user_id uuid references auth.users(id) on delete set null,
  period_key text,
  status text not null default 'enviado',
  provider_id text,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists email_log_kind_period on public.email_log (kind, period_key);
alter table public.email_log enable row level security;
create policy email_log_team_select on public.email_log for select to authenticated using (private.is_team());

-- ---------------------------------------------------------------------------
-- Metas da equipe
-- ---------------------------------------------------------------------------
create table if not exists public.team_goals (
  metric text primary key check (metric in ('adocoes','animais_publicados','cadastros','visitas')),
  monthly_target integer not null check (monthly_target > 0),
  active boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.team_goals enable row level security;
create policy team_goals_team_select on public.team_goals for select to authenticated using (private.is_team());
create policy team_goals_admin_write on public.team_goals for all to authenticated using (private.is_admin()) with check (private.is_admin());

insert into public.team_goals (metric, monthly_target) values
  ('adocoes', 10), ('animais_publicados', 20), ('cadastros', 100), ('visitas', 2000)
on conflict (metric) do nothing;

-- ---------------------------------------------------------------------------
-- Visitas: sessões que viram 2+ páginas (o resto saiu na primeira página)
-- ---------------------------------------------------------------------------
alter table public.site_visits_daily add column if not exists engaged integer not null default 0;

drop function if exists public.track_visit(text, boolean, boolean);
create or replace function public.track_visit(p_path text, p_new_session boolean default false, p_mobile boolean default false, p_engaged boolean default false)
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_path text := lower(coalesce(p_path, ''));
  v_day  date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_path !~ '^/[a-z0-9/*_-]{0,79}$' then return; end if;
  insert into public.site_visits_daily as v (day, path, views, sessions, mobile, engaged)
  values (v_day, v_path, 1, case when p_new_session then 1 else 0 end, case when p_mobile then 1 else 0 end, case when p_engaged then 1 else 0 end)
  on conflict (day, path) do update
    set views = v.views + 1,
        sessions = v.sessions + case when p_new_session then 1 else 0 end,
        mobile = v.mobile + case when p_mobile then 1 else 0 end,
        engaged = v.engaged + case when p_engaged then 1 else 0 end;
end $$;
grant execute on function public.track_visit(text, boolean, boolean, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Descadastro por token (link do e-mail; não exige login)
-- ---------------------------------------------------------------------------
create or replace function public.email_unsubscribe(p_token uuid)
returns boolean language plpgsql security definer set search_path to '' as $$
declare v_user uuid;
begin
  update public.email_prefs set digest = false, updated_at = now()
   where unsubscribe_token = p_token returning user_id into v_user;
  if v_user is null then return false; end if;
  insert into public.consents (user_id, consent_type, version, granted, source)
  values (v_user, 'marketing', 'email-descadastro', false, 'link_email');
  insert into public.email_log (kind, user_id, status) values ('descadastro', v_user, 'ok');
  return true;
end $$;
revoke all on function public.email_unsubscribe(uuid) from public;
grant execute on function public.email_unsubscribe(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Segredo do agendador: o pg_cron envia; a função de e-mail confere.
-- ---------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'emails_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'emails_cron_secret');
  end if;
end $$;

create or replace function public.emails_check_secret(p_secret text)
returns boolean language sql security definer set search_path to '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'emails_cron_secret' and decrypted_secret = p_secret);
$$;
revoke all on function public.emails_check_secret(text) from public, anon, authenticated;
grant execute on function public.emails_check_secret(text) to service_role;

-- ---------------------------------------------------------------------------
-- Números de um período [p_from, p_to) para relatórios e metas
-- ---------------------------------------------------------------------------
create or replace function public.emails_period_stats(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path to '' as $$
  with v as (
    select coalesce(sum(views),0) views, coalesce(sum(sessions),0) sessions,
           coalesce(sum(engaged),0) engaged, coalesce(sum(mobile),0) mobile
      from public.site_visits_daily where day >= p_from and day < p_to
  ), tz as (
    select (p_from::timestamp at time zone 'America/Sao_Paulo') a, (p_to::timestamp at time zone 'America/Sao_Paulo') b
  )
  select jsonb_build_object(
    'visitas', (select sessions from v),
    'paginas_vistas', (select views from v),
    'ficaram', least((select engaged from v), (select sessions from v)),
    'sairam_na_primeira', greatest((select sessions - engaged from v), 0),
    'celular', (select mobile from v),
    'top_paginas', coalesce((select jsonb_agg(x) from (
        select path, sum(views) views from public.site_visits_daily
         where day >= p_from and day < p_to group by path order by 2 desc limit 6) x), '[]'::jsonb),
    'cadastros', (select count(*) from public.profiles, tz where created_at >= tz.a and created_at < tz.b),
    'cadastros_tipo', coalesce((select jsonb_object_agg(account_type, n) from (
        select account_type, count(*) n from public.profiles, tz where created_at >= tz.a and created_at < tz.b group by 1) x), '{}'::jsonb),
    'animais_publicados', (select count(*) from public.animals, tz where approved_at >= tz.a and approved_at < tz.b),
    'adocoes', (select count(*) from public.animals, tz where adopted_at >= tz.a and adopted_at < tz.b),
    'pedidos_adocao', (select count(*) from public.adoption_applications, tz where created_at >= tz.a and created_at < tz.b),
    'organizacoes_novas', (select count(*) from public.organizations, tz where created_at >= tz.a and created_at < tz.b),
    'contatos', (select count(*) from public.contact_messages, tz where created_at >= tz.a and created_at < tz.b),
    'descadastros', (select count(*) from public.email_log, tz where kind = 'descadastro' and created_at >= tz.a and created_at < tz.b),
    'pedidos_exclusao', (select count(*) from public.data_subject_requests, tz where request_type = 'eliminacao' and created_at >= tz.a and created_at < tz.b),
    'disponiveis_agora', (select count(*) from public.animals where status = 'disponivel'),
    'pendencias_moderacao', (select count(*) from public.animals where status = 'em_analise')
                          + (select count(*) from public.organizations where status = 'pendente')
  );
$$;
revoke all on function public.emails_period_stats(date, date) from public, anon, authenticated;
grant execute on function public.emails_period_stats(date, date) to service_role;

-- ---------------------------------------------------------------------------
-- Agendamentos (horários em UTC; Brasília = UTC-3)
-- ---------------------------------------------------------------------------
create or replace function private.emails_call(p_action text)
returns void language plpgsql security definer set search_path to '' as $$
begin
  perform net.http_post(
    url := 'https://phfeodwytcvrnesythiv.supabase.co/functions/v1/emails?acao=' || p_action,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'emails_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function private.emails_call(text) from public, anon, authenticated;

select cron.unschedule(jobname) from cron.job where jobname in ('emails-relatorio-semanal','emails-resumo-animais','emails-metas-fechamento','emails-metas-alerta');
select cron.schedule('emails-relatorio-semanal', '0 11 * * 1', $$select private.emails_call('relatorio')$$);   -- segunda 08:00
select cron.schedule('emails-resumo-animais',    '0 13 * * 4', $$select private.emails_call('resumo')$$);      -- quinta 10:00
select cron.schedule('emails-metas-fechamento',  '30 11 1 * *', $$select private.emails_call('metas-fechamento')$$); -- dia 1, 08:30
select cron.schedule('emails-metas-alerta',      '30 11 20 * *', $$select private.emails_call('metas-alerta')$$);    -- dia 20, 08:30
