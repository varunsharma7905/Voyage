-- Job-hunt upgrade: extra columns on `companies` and the `contacts` table (People).
-- The app reads these columns, so a fresh setup needs this file after schema.sql.
-- Safe to run more than once, and safe if you already ran an older copy of it.

alter table public.companies add column if not exists category       text not null default '';
alter table public.companies add column if not exists fit            numeric;
alter table public.companies add column if not exists commute        text not null default '';
alter table public.companies add column if not exists source         text not null default '';
alter table public.companies add column if not exists apply_email    text not null default '';
alter table public.companies add column if not exists deadline       date;
alter table public.companies add column if not exists resume_version text not null default '';
alter table public.companies add column if not exists cover_note     text not null default '';
alter table public.companies add column if not exists applied_on     date;
alter table public.companies add column if not exists follow_up_on   date;

create table if not exists public.contacts (
  id               bigint generated always as identity primary key,
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  company_id       bigint references public.companies (id) on delete set null,
  name             text not null check (char_length(btrim(name)) > 0),
  role             text not null default '',
  email            text not null default '',
  email_status     text not null default '',
  linkedin         text not null default '',
  stage            text not null default 'To contact',
  sent_count       integer not null default 0,
  last_sent_on     date,
  next_follow_up_on date,
  connect_sent_on  date,
  notes            text not null default '',
  created_at       timestamptz not null default now()
);
create index if not exists contacts_user_idx on public.contacts (user_id);

alter table public.contacts enable row level security;
revoke all on public.contacts from anon;
grant select, insert, update, delete on public.contacts to authenticated;
drop policy if exists "own contacts" on public.contacts;
create policy "own contacts" on public.contacts for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (company_id is null or exists (select 1 from public.companies c where c.id = company_id and c.user_id = (select auth.uid())))
  );
