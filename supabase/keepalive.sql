-- Keep-alive for the free Supabase plan (it pauses a project after about a week with no activity).
-- Run this ONCE in SQL Editor. A GitHub Action (.github/workflows/keep-supabase-awake.yml) then calls it twice a week.
-- The function reveals nothing and touches no data: it only returns the current time.

create or replace function public.keepalive() returns timestamptz
language sql stable security definer set search_path = '' as $$ select now() $$;

revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
