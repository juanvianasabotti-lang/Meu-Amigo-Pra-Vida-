-- Resumo da central para o botão flutuante: contagens e as 3 conversas mais recentes.
create or replace function public.central_summary()
returns jsonb language sql stable security definer set search_path to '' as $$
  with i as (select * from public.central_inbox())
  select jsonb_build_object(
    'needs_me', (select count(*) from i where needs_me),
    'unread', (select coalesce(sum(unread), 0) from i),
    'total', (select count(*) from i),
    'recent', coalesce((select jsonb_agg(r) from (
       select key, kind, title, subtitle, image, last_body, last_at, unread, needs_me
       from i order by needs_me desc, last_at desc nulls last limit 3) r), '[]'::jsonb));
$$;
revoke all on function public.central_summary() from public, anon;
grant execute on function public.central_summary() to authenticated;
