-- Voyage "Together": chat, posts and Google Meet links shared between you and Kiran.
-- Run this ONCE in Supabase: SQL Editor -> New query -> paste everything -> Run.
-- It is safe to run again (nothing is dropped, existing messages and posts are kept).
--
-- Privacy model
--   chat      : only the two people in a conversation can see it. Nobody else, ever.
--   posts     : visible to everyone who has a login (that is you and Kiran, sign-ups are off).
--   meetings  : same as posts.
--   everything else in Voyage stays private to its owner, nothing here changes that.

-- ---------------------------------------------------------------- people
-- A small public card per login, so the two of you can find each other.
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  name       text not null default '' check (char_length(name) <= 60),
  created_at timestamptz not null default now()
);

insert into public.profiles (id, name)
select u.id,
       coalesce(
         nullif((select s.value from public.settings s where s.user_id = u.id and s.key = 'display_name'), ''),
         nullif(initcap(regexp_replace(split_part(u.email, '@', 1), '[._+0-9-].*$', '')), ''),
         'Friend')
from auth.users u
on conflict (id) do nothing;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name)
  values (new.id, coalesce(nullif(initcap(regexp_replace(split_part(new.email, '@', 1), '[._+0-9-].*$', '')), ''), 'Friend'))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists voyage_new_user on auth.users;
create trigger voyage_new_user after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
revoke all on public.profiles from anon;
grant select, insert (id, name), update (name) on public.profiles to authenticated;
drop policy if exists "see everyone" on public.profiles;
create policy "see everyone" on public.profiles for select to authenticated using (true);
drop policy if exists "add my card" on public.profiles;
create policy "add my card" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "edit my card" on public.profiles;
create policy "edit my card" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- ---------------------------------------------------------------- chat
create table if not exists public.messages (
  id               bigint generated always as identity primary key,
  sender_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  recipient_id     uuid not null references auth.users (id) on delete cascade,
  body             text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at       timestamptz not null default now(),
  read_at          timestamptz,                         -- set when the other person has opened it (the blue ticks)
  sender_hidden    boolean not null default false,      -- "delete for me" by the sender
  recipient_hidden boolean not null default false,      -- "delete for me" by the receiver
  check (sender_id <> recipient_id)
);
create index if not exists messages_pair_idx   on public.messages (sender_id, recipient_id, id desc);
create index if not exists messages_unread_idx on public.messages (recipient_id) where read_at is null;

-- Who may change what on an existing message. The text itself can never be edited.
create or replace function public.messages_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;                       -- SQL editor / scheduled jobs
  if new.id is distinct from old.id or new.sender_id is distinct from old.sender_id
     or new.recipient_id is distinct from old.recipient_id or new.body is distinct from old.body
     or new.created_at is distinct from old.created_at then
    raise exception 'A message cannot be edited.' using errcode = '42501';
  end if;
  if auth.uid() = old.sender_id then
    if new.read_at is distinct from old.read_at or new.recipient_hidden is distinct from old.recipient_hidden then
      raise exception 'Not allowed.' using errcode = '42501';
    end if;
  elsif auth.uid() = old.recipient_id then
    if new.sender_hidden is distinct from old.sender_hidden then
      raise exception 'Not allowed.' using errcode = '42501';
    end if;
    if old.read_at is not null then new.read_at := old.read_at;          -- "seen" can't be undone or faked
    elsif new.read_at is not null then new.read_at := now(); end if;     -- always the server's clock
  else
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists messages_guard on public.messages;
create trigger messages_guard before update on public.messages
  for each row execute function public.messages_guard();

alter table public.messages enable row level security;
revoke all on public.messages from anon;
grant select, delete on public.messages to authenticated;
grant insert (recipient_id, body) on public.messages to authenticated;
grant update (read_at, sender_hidden, recipient_hidden) on public.messages to authenticated;

drop policy if exists "my conversations" on public.messages;
create policy "my conversations" on public.messages for select to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id));
drop policy if exists "send as me" on public.messages;
create policy "send as me" on public.messages for insert to authenticated
  with check ((select auth.uid()) = sender_id and recipient_id <> sender_id
              and exists (select 1 from public.profiles p where p.id = recipient_id));
drop policy if exists "mark seen or hide" on public.messages;
create policy "mark seen or hide" on public.messages for update to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id))
  with check ((select auth.uid()) in (sender_id, recipient_id));
drop policy if exists "delete my own for everyone" on public.messages;
create policy "delete my own for everyone" on public.messages for delete to authenticated
  using ((select auth.uid()) = sender_id);

-- Auto-delete setting. One row per pair of people, so it is the same for both of you.
create table if not exists public.chat_settings (
  user_a         uuid not null references auth.users (id) on delete cascade,
  user_b         uuid not null references auth.users (id) on delete cascade,
  retention_days integer check (retention_days is null or retention_days between 1 and 3650),
  updated_by     uuid,
  updated_at     timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
alter table public.chat_settings enable row level security;
revoke all on public.chat_settings from anon;
grant select on public.chat_settings to authenticated;           -- changes go through set_chat_retention()
drop policy if exists "my chat settings" on public.chat_settings;
create policy "my chat settings" on public.chat_settings for select to authenticated
  using ((select auth.uid()) in (user_a, user_b));

create or replace function public.set_chat_retention(partner uuid, days integer) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or partner is null or partner = me then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = partner) then raise exception 'Unknown person.'; end if;
  if days is not null and (days < 1 or days > 3650) then raise exception 'Choose between 1 and 3650 days.'; end if;
  insert into public.chat_settings as c (user_a, user_b, retention_days, updated_by, updated_at)
  values (least(me, partner), greatest(me, partner), days, me, now())
  on conflict (user_a, user_b) do update set retention_days = excluded.retention_days, updated_by = me, updated_at = now();
end $$;

-- Deletes expired messages (and messages both of you removed "for me"). Called by the app and, if available, once a day.
create or replace function public.purge_chat_all() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; k integer;
begin
  delete from public.messages m using public.chat_settings c
   where c.retention_days is not null
     and ((c.user_a = m.sender_id and c.user_b = m.recipient_id) or (c.user_a = m.recipient_id and c.user_b = m.sender_id))
     and m.created_at < now() - make_interval(days => c.retention_days);
  get diagnostics n = row_count;
  delete from public.messages where sender_hidden and recipient_hidden;
  get diagnostics k = row_count;
  return n + k;
end $$;
create or replace function public.purge_chat() returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return 0; end if;
  return public.purge_chat_all();
end $$;

-- "Clear chat" for me only: everything, or only messages older than N days.
create or replace function public.clear_chat(partner uuid, older_than_days integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); cutoff timestamptz;
begin
  if me is null or partner is null or partner = me then raise exception 'Not allowed.' using errcode = '42501'; end if;
  cutoff := case when older_than_days is null then 'infinity'::timestamptz else now() - make_interval(days => older_than_days) end;
  update public.messages set sender_hidden = true    where sender_id = me and recipient_id = partner and created_at < cutoff;
  update public.messages set recipient_hidden = true where recipient_id = me and sender_id = partner and created_at < cutoff;
  delete from public.messages where sender_hidden and recipient_hidden;
end $$;

-- ---------------------------------------------------------------- posts
create table if not exists public.posts (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null default 'note' check (kind in ('note', 'goal')),
  body       text not null check (char_length(btrim(body)) between 1 and 2000),
  due_on     date,
  target     integer check (target is null or target between 1 and 100000),
  unit       text not null default '' check (char_length(unit) <= 30),
  progress   integer not null default 0 check (progress between 0 and 100000),
  done       boolean not null default false,
  done_by    uuid references auth.users (id) on delete set null,
  done_at    timestamptz,
  pinned     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists posts_feed_idx on public.posts (pinned desc, id desc);

-- The author can change everything. The other person can only move a goal forward (progress, done).
create or replace function public.posts_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and auth.uid() is distinct from old.user_id then
    if new.user_id is distinct from old.user_id or new.kind is distinct from old.kind or new.body is distinct from old.body
       or new.due_on is distinct from old.due_on or new.target is distinct from old.target or new.unit is distinct from old.unit
       or new.pinned is distinct from old.pinned or new.created_at is distinct from old.created_at then
      raise exception 'Only the author can edit this post.' using errcode = '42501';
    end if;
  end if;
  if new.done and not old.done then new.done_by := auth.uid(); new.done_at := now();
  elsif not new.done then new.done_by := null; new.done_at := null;
  else new.done_by := old.done_by; new.done_at := old.done_at; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists posts_guard on public.posts;
create trigger posts_guard before update on public.posts
  for each row execute function public.posts_guard();

alter table public.posts enable row level security;
revoke all on public.posts from anon;
grant select, delete on public.posts to authenticated;
grant insert (kind, body, due_on, target, unit, pinned) on public.posts to authenticated;
grant update (kind, body, due_on, target, unit, pinned, progress, done) on public.posts to authenticated;
drop policy if exists "read posts" on public.posts;
create policy "read posts" on public.posts for select to authenticated using (true);
drop policy if exists "write my posts" on public.posts;
create policy "write my posts" on public.posts for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "update posts" on public.posts;
create policy "update posts" on public.posts for update to authenticated using (true) with check (true);   -- the guard above decides what
drop policy if exists "delete my posts" on public.posts;
create policy "delete my posts" on public.posts for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- Google Meet links
create table if not exists public.meetings (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null default '' check (char_length(title) <= 80),
  url        text not null check (url ~ '^https://meet\.google\.com/[A-Za-z0-9_/-]+$' and char_length(url) <= 120),
  starts_at  timestamptz,                    -- empty = "now"
  ended      boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists meetings_idx on public.meetings (id desc);

alter table public.meetings enable row level security;
revoke all on public.meetings from anon;
grant select, delete on public.meetings to authenticated;
grant insert (title, url, starts_at) on public.meetings to authenticated;
grant update (ended) on public.meetings to authenticated;                  -- either of you can end a call
drop policy if exists "read meetings" on public.meetings;
create policy "read meetings" on public.meetings for select to authenticated using (true);
drop policy if exists "add my meetings" on public.meetings;
create policy "add my meetings" on public.meetings for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "end meetings" on public.meetings;
create policy "end meetings" on public.meetings for update to authenticated using (true) with check (true);
drop policy if exists "delete my meetings" on public.meetings;
create policy "delete my meetings" on public.meetings for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- permissions on the helper functions
revoke all on function public.set_chat_retention(uuid, integer) from public, anon;
revoke all on function public.purge_chat_all()                  from public, anon, authenticated;
revoke all on function public.purge_chat()                      from public, anon;
revoke all on function public.clear_chat(uuid, integer)         from public, anon;
grant execute on function public.set_chat_retention(uuid, integer) to authenticated;
grant execute on function public.purge_chat()                      to authenticated;
grant execute on function public.clear_chat(uuid, integer)         to authenticated;

-- ---------------------------------------------------------------- daily clean-up (optional, needs pg_cron)
-- The app also cleans up whenever either of you opens it, so this only matters if nobody opens it for weeks.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('voyage-purge-chat', '15 21 * * *', 'select public.purge_chat_all()');
exception when others then
  raise notice 'pg_cron is not available, skipping the daily clean-up (the app cleans up when opened): %', sqlerrm;
end $$;
