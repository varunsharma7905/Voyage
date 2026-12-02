-- Voyage "Practice exams": a shared question bank, timed attempts and question reports.
-- Run this ONCE in Supabase: SQL Editor -> New query -> paste everything -> Run. Safe to run again.
--
-- Who can see what
--   mocks, questions, passages, figures : everyone with a login (you and Kiran). One upload serves both of you.
--   attempts (your answers while you sit a mock) : only you. Scores are shared later, by the scoreboard.
--   reports ("this question looks wrong") : everyone with a login.
-- Only the person who imported an exam can delete it.
--
-- The old manual score log (public.mocks) is replaced by this feature. It is removed below.
-- If you ever logged scores there and want to keep them, do NOT run this file until you have exported that table.
drop table if exists public.mocks cascade;

-- ---------------------------------------------------------------- the mock itself
create table if not exists public.exams (
  id           bigint generated always as identity primary key,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  title        text not null check (char_length(btrim(title)) between 1 and 120),
  source       text not null default '' check (char_length(source) <= 200),
  pattern      text not null check (pattern in ('old200', 'new150', 'custom')),
  duration_min integer not null check (duration_min between 1 and 300),
  sections     jsonb not null check (jsonb_typeof(sections) = 'array'),   -- [{code,name,count}]
  q_count      integer not null check (q_count between 1 and 400),
  created_at   timestamptz not null default now()
);

create table if not exists public.exam_images (
  id      bigint generated always as identity primary key,
  exam_id bigint not null references public.exams (id) on delete cascade,
  key     text not null check (char_length(key) <= 40),
  data    text not null check (data ~ '^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$' and char_length(data) <= 450000)
);
create index if not exists exam_images_exam_idx on public.exam_images (exam_id);

create table if not exists public.exam_passages (
  id       bigint generated always as identity primary key,
  exam_id  bigint not null references public.exams (id) on delete cascade,
  key      text not null check (char_length(key) <= 40),
  sec      text not null check (char_length(sec) <= 12),
  body     text not null default '' check (char_length(body) <= 20000),
  image_id bigint references public.exam_images (id) on delete set null
);
create index if not exists exam_passages_exam_idx on public.exam_passages (exam_id);

create table if not exists public.exam_questions (
  id         bigint generated always as identity primary key,
  exam_id    bigint not null references public.exams (id) on delete cascade,
  n          integer not null check (n between 1 and 400),
  sec        text not null check (char_length(sec) <= 12),
  topic      text not null default '' check (char_length(topic) <= 80),
  passage_id bigint references public.exam_passages (id) on delete set null,
  stem       text not null default '' check (char_length(stem) <= 8000),
  image_id   bigint references public.exam_images (id) on delete set null,
  options    jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 5),
  answer     smallint not null check (answer between 0 and 4),
  solution   text not null default '' check (char_length(solution) <= 10000),
  status     text not null default 'ok' check (status in ('ok', 'dropped', 'all_correct')),   -- used when a question is found to be broken
  unique (exam_id, n),
  check (answer < jsonb_array_length(options)),
  check (stem <> '' or image_id is not null)
);
create index if not exists exam_questions_exam_idx on public.exam_questions (exam_id, n);

-- ---------------------------------------------------------------- your attempts (private)
create table if not exists public.exam_attempts (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exam_id      bigint not null references public.exams (id) on delete cascade,
  status       text not null default 'in_progress' check (status in ('in_progress', 'submitted')),
  started_at   timestamptz not null default now(),
  ends_at      timestamptz not null,
  submitted_at timestamptz,
  resp         jsonb not null default '{}' check (jsonb_typeof(resp) = 'object' and pg_column_size(resp) < 400000),
  cur          integer not null default 0,
  score_raw    integer,           -- snapshot at submit time: all correct answers
  score_conf   integer,           -- snapshot at submit time: without the questions you marked as a guess
  q_total      integer
);
create unique index if not exists exam_attempts_one_open on public.exam_attempts (user_id, exam_id) where status = 'in_progress';
create index if not exists exam_attempts_user_idx on public.exam_attempts (user_id, exam_id);

-- a submitted attempt is final
create or replace function public.attempt_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and old.status = 'submitted' then
    raise exception 'This attempt is already submitted.' using errcode = '42501';
  end if;
  if new.user_id is distinct from old.user_id or new.exam_id is distinct from old.exam_id
     or new.started_at is distinct from old.started_at or new.ends_at is distinct from old.ends_at then
    if auth.uid() is not null then raise exception 'Not allowed.' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
drop trigger if exists attempt_guard on public.exam_attempts;
create trigger attempt_guard before update on public.exam_attempts
  for each row execute function public.attempt_guard();

-- ---------------------------------------------------------------- "this question looks wrong"
create table if not exists public.exam_reports (
  id          bigint generated always as identity primary key,
  question_id bigint not null references public.exam_questions (id) on delete cascade,
  exam_id     bigint not null references public.exams (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reason      text not null check (reason in ('wrong_key', 'wrong_option', 'missing_figure', 'typo', 'unclear', 'other')),
  note        text not null default '' check (char_length(note) <= 600),
  suggested   smallint check (suggested between 0 and 4),
  status      text not null default 'open' check (status in ('open', 'fixed', 'rejected')),
  created_at  timestamptz not null default now()
);
create index if not exists exam_reports_exam_idx on public.exam_reports (exam_id, status);

-- ---------------------------------------------------------------- permissions
alter table public.exams            enable row level security;
alter table public.exam_images      enable row level security;
alter table public.exam_passages    enable row level security;
alter table public.exam_questions   enable row level security;
alter table public.exam_attempts    enable row level security;
alter table public.exam_reports enable row level security;

revoke all on public.exams, public.exam_images, public.exam_passages, public.exam_questions, public.exam_attempts, public.exam_reports from anon;
grant select, delete on public.exams, public.exam_images, public.exam_passages, public.exam_questions to authenticated;
grant insert (title, source, pattern, duration_min, sections, q_count) on public.exams to authenticated;
grant insert (exam_id, key, data) on public.exam_images to authenticated;
grant insert (exam_id, key, sec, body, image_id) on public.exam_passages to authenticated;
grant insert (exam_id, n, sec, topic, passage_id, stem, image_id, options, answer, solution) on public.exam_questions to authenticated;
grant select, delete on public.exam_attempts to authenticated;
grant insert (exam_id, ends_at, resp, cur) on public.exam_attempts to authenticated;
grant update (status, submitted_at, resp, cur, score_raw, score_conf, q_total) on public.exam_attempts to authenticated;
grant select, delete on public.exam_reports to authenticated;
grant insert (question_id, exam_id, reason, note, suggested) on public.exam_reports to authenticated;

-- everyone with a login can read the bank
drop policy if exists "read exams" on public.exams;
create policy "read exams" on public.exams for select to authenticated using (true);
drop policy if exists "add my exam" on public.exams;
create policy "add my exam" on public.exams for insert to authenticated with check ((select auth.uid()) = created_by);
drop policy if exists "delete my exam" on public.exams;
create policy "delete my exam" on public.exams for delete to authenticated using ((select auth.uid()) = created_by);

do $$
declare t text;
begin
  foreach t in array array['exam_images', 'exam_passages', 'exam_questions'] loop
    execute format('drop policy if exists "read" on public.%I', t);
    execute format('create policy "read" on public.%I for select to authenticated using (true)', t);
    execute format('drop policy if exists "add to my exam" on public.%I', t);
    execute format($p$create policy "add to my exam" on public.%I for insert to authenticated
      with check (exists (select 1 from public.exams m where m.id = exam_id and m.created_by = (select auth.uid())))$p$, t);
  end loop;
end $$;

-- attempts are private
drop policy if exists "my attempts" on public.exam_attempts;
create policy "my attempts" on public.exam_attempts for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- reports are shared
drop policy if exists "read reports" on public.exam_reports;
create policy "read reports" on public.exam_reports for select to authenticated using (true);
drop policy if exists "add my report" on public.exam_reports;
create policy "add my report" on public.exam_reports for insert to authenticated
  with check ((select auth.uid()) = user_id and exists (select 1 from public.exam_questions q where q.id = question_id and q.exam_id = exam_reports.exam_id));
drop policy if exists "delete my report" on public.exam_reports;
create policy "delete my report" on public.exam_reports for delete to authenticated using ((select auth.uid()) = user_id);

-- ================================================================ Stage 4: fixing reported questions
-- Fixes are made through one function so that the answer key, the report list and everybody's scores
-- always change together, in one step. Anyone with a login here (you and your friend) can fix a question.

-- who changed what (so a fix can be undone by setting the old answer again)
create table if not exists public.exam_fixes (
  id          bigint generated always as identity primary key,
  exam_id     bigint not null references public.exams (id) on delete cascade,
  question_id bigint not null references public.exam_questions (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  action      text not null check (action in ('set_answer', 'drop', 'all_correct', 'restore', 'dismiss')),
  old_answer  smallint, new_answer smallint, old_status text, new_status text,
  created_at  timestamptz not null default now()
);
create index if not exists exam_fixes_exam_idx on public.exam_fixes (exam_id, created_at desc);
alter table public.exam_fixes enable row level security;
revoke all on public.exam_fixes from anon;
grant select on public.exam_fixes to authenticated;
drop policy if exists "read fixes" on public.exam_fixes;
create policy "read fixes" on public.exam_fixes for select to authenticated using (true);

-- the attempt guard now lets the re-scoring function through (and nobody else)
create or replace function public.attempt_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_setting('voyage.rescoring', true) = 'on' then
    if new.user_id is distinct from old.user_id or new.exam_id is distinct from old.exam_id or new.resp is distinct from old.resp
       or new.status is distinct from old.status then
      raise exception 'Not allowed.' using errcode = '42501';
    end if;
    return new;
  end if;
  if auth.uid() is not null and old.status = 'submitted' then
    raise exception 'This attempt is already submitted.' using errcode = '42501';
  end if;
  if new.user_id is distinct from old.user_id or new.exam_id is distinct from old.exam_id
     or new.started_at is distinct from old.started_at or new.ends_at is distinct from old.ends_at then
    if auth.uid() is not null then raise exception 'Not allowed.' using errcode = '42501'; end if;
  end if;
  return new;
end $$;

-- recompute the saved scores of every submitted attempt on one exam from the current answer key
create or replace function public.exam_rescore(p_exam bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('voyage.rescoring', 'on', true);
  update public.exam_attempts a set
    q_total    = s.total,
    score_raw  = s.raw,
    score_conf = s.conf
  from (
    select a2.id,
      (select count(*) from public.exam_questions q where q.exam_id = p_exam and q.status <> 'dropped') as total,
      (select count(*) from public.exam_questions q
         where q.exam_id = p_exam and q.status <> 'dropped'
           and (q.status = 'all_correct' or (a2.resp -> q.id::text ->> 'a')::int = q.answer)) as raw,
      (select count(*) from public.exam_questions q
         where q.exam_id = p_exam and q.status <> 'dropped'
           and (q.status = 'all_correct' or (a2.resp -> q.id::text ->> 'a')::int = q.answer)
           and coalesce(a2.resp -> q.id::text ->> 'g', '') not in ('1', 'true')) as conf
    from public.exam_attempts a2 where a2.exam_id = p_exam and a2.status = 'submitted'
  ) s
  where a.id = s.id;
  perform set_config('voyage.rescoring', 'off', true);
end $$;
revoke all on function public.exam_rescore(bigint) from public, anon, authenticated;

-- action: set_answer (needs p_answer), drop, all_correct, restore, dismiss
create or replace function public.exam_fix_question(p_question bigint, p_action text, p_answer smallint default null)
returns void language plpgsql security definer set search_path = '' as $$
declare q public.exam_questions; me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in.' using errcode = '42501'; end if;
  select * into q from public.exam_questions where id = p_question;
  if not found then raise exception 'That question no longer exists.'; end if;

  if p_action = 'set_answer' then
    if p_answer is null or p_answer < 0 or p_answer >= jsonb_array_length(q.options) then raise exception 'Pick one of the options.'; end if;
    update public.exam_questions set answer = p_answer, status = 'ok' where id = q.id;
    insert into public.exam_fixes (exam_id, question_id, user_id, action, old_answer, new_answer, old_status, new_status)
      values (q.exam_id, q.id, me, p_action, q.answer, p_answer, q.status, 'ok');
  elsif p_action in ('drop', 'all_correct', 'restore') then
    update public.exam_questions set status = case p_action when 'drop' then 'dropped' when 'all_correct' then 'all_correct' else 'ok' end where id = q.id;
    insert into public.exam_fixes (exam_id, question_id, user_id, action, old_answer, new_answer, old_status, new_status)
      values (q.exam_id, q.id, me, p_action, q.answer, q.answer, q.status, case p_action when 'drop' then 'dropped' when 'all_correct' then 'all_correct' else 'ok' end);
  elsif p_action = 'dismiss' then
    insert into public.exam_fixes (exam_id, question_id, user_id, action, old_answer, new_answer, old_status, new_status)
      values (q.exam_id, q.id, me, p_action, q.answer, q.answer, q.status, q.status);
  else
    raise exception 'Unknown action.';
  end if;

  update public.exam_reports set status = case when p_action = 'dismiss' then 'rejected' else 'fixed' end
    where question_id = q.id and status = 'open';
  perform public.exam_rescore(q.exam_id);
end $$;
revoke all on function public.exam_fix_question(bigint, text, smallint) from public, anon;
grant execute on function public.exam_fix_question(bigint, text, smallint) to authenticated;

-- ================================================================ Stage 5: the scoreboard
-- Attempts are private (your answers, your timing). The scoreboard only needs the finished scores, so this function
-- hands out exactly that, for submitted attempts only, and nothing else about them.
create or replace function public.exam_scores()
returns table (attempt_id bigint, exam_id bigint, user_id uuid, score_raw integer, score_conf integer, q_total integer, started_at timestamptz, submitted_at timestamptz)
language sql security definer set search_path = '' stable as $$
  select a.id, a.exam_id, a.user_id, a.score_raw, a.score_conf, a.q_total, a.started_at, a.submitted_at
  from public.exam_attempts a
  where a.status = 'submitted' and a.score_raw is not null and auth.uid() is not null
  order by a.id desc limit 3000
$$;
revoke all on function public.exam_scores() from public, anon;
grant execute on function public.exam_scores() to authenticated;

-- make the new functions visible to the API straight away
notify pgrst, 'reload schema';
