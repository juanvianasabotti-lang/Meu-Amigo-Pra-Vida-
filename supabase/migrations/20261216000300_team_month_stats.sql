-- Números do mês corrente para o bloco de metas do painel da equipe.
create or replace function public.team_month_stats()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare d date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not private.is_team() then raise exception 'acesso só da equipe' using errcode = '42501'; end if;
  return public.emails_period_stats(date_trunc('month', d)::date, d + 1);
end $$;
revoke all on function public.team_month_stats() from public, anon;
grant execute on function public.team_month_stats() to authenticated;
