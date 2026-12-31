-- StudyForge M1 schema. Matches CLAUDE.md section 6 (M1).
-- Access rules (CLAUDE.md overrides):
--   * profiles.plan and usage are read-only to the app (SELECT only).
--   * Users may insert and delete their own documents.
--   * Decks, cards, quiz questions are created by the generate function (service role).
--   * Users may update only the SM-2 columns of their own cards.

-- One profile per auth user. Created by the trigger below.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  created_at timestamptz not null default now()
);

-- Notes the user pasted or uploaded (text is already extracted, max 24,000 characters).
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  text text not null,
  created_at timestamptz not null default now()
);

create index if not exists documents_user_created_idx
  on public.documents (user_id, created_at desc);

-- Weekly upload counter. week = Monday of the ISO week (UTC). Written only by generate.
create table if not exists public.usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  week date not null,
  count int not null default 0 check (count >= 0),
  primary key (user_id, week)
);

-- One deck per successful generate call.
create table if not exists public.decks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  summary text not null,
  created_at timestamptz not null default now()
);

create index if not exists decks_user_created_idx
  on public.decks (user_id, created_at desc);

-- Flashcards with SM-2 scheduling state.
create table if not exists public.cards (
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null references public.decks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  front text not null,
  back text not null,
  ease float not null default 2.5,
  interval int not null default 0,
  reps int not null default 0,
  due date not null default current_date
);

create index if not exists cards_user_due_idx
  on public.cards (user_id, due);

create index if not exists cards_deck_idx
  on public.cards (deck_id);

-- Quiz questions: exactly 4 options per question (CLAUDE.md section 3).
create table if not exists public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null references public.decks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  question text not null,
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4),
  answer_index int not null check (answer_index between 0 and 3),
  explanation text not null
);

create index if not exists quiz_questions_deck_idx
  on public.quiz_questions (deck_id);

-- Quiz results.
create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  deck_id uuid not null references public.decks(id) on delete cascade,
  score int not null check (score >= 0),
  total int not null check (total > 0),
  created_at timestamptz not null default now(),
  check (score <= total)
);

create index if not exists quiz_attempts_user_idx
  on public.quiz_attempts (user_id, created_at desc);

-- Trigger: create a profile row for every new auth user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id)
  values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles for users created before this migration.
insert into public.profiles (id)
select id from auth.users
on conflict (id) do nothing;

-- Row level security: every table is enabled, and every policy is scoped to auth.uid().
alter table public.profiles enable row level security;
alter table public.documents enable row level security;
alter table public.usage enable row level security;
alter table public.decks enable row level security;
alter table public.cards enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.quiz_attempts enable row level security;

drop policy if exists "profiles: select own" on public.profiles;
create policy "profiles: select own" on public.profiles
  for select to authenticated
  using (id = auth.uid());

drop policy if exists "documents: select own" on public.documents;
create policy "documents: select own" on public.documents
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "documents: insert own" on public.documents;
create policy "documents: insert own" on public.documents
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "documents: delete own" on public.documents;
create policy "documents: delete own" on public.documents
  for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists "usage: select own" on public.usage;
create policy "usage: select own" on public.usage
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "decks: select own" on public.decks;
create policy "decks: select own" on public.decks
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "cards: select own" on public.cards;
create policy "cards: select own" on public.cards
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "cards: update own" on public.cards;
create policy "cards: update own" on public.cards
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "quiz_questions: select own" on public.quiz_questions;
create policy "quiz_questions: select own" on public.quiz_questions
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "quiz_attempts: select own" on public.quiz_attempts;
create policy "quiz_attempts: select own" on public.quiz_attempts
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "quiz_attempts: insert own" on public.quiz_attempts;
create policy "quiz_attempts: insert own" on public.quiz_attempts
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.decks d
      where d.id = deck_id and d.user_id = auth.uid()
    )
  );

-- Explicit grants. Supabase's default privileges give anon and authenticated broad access
-- to new public tables, so revoke everything first, then grant only what the app needs.
revoke all on public.profiles, public.documents, public.usage, public.decks,
  public.cards, public.quiz_questions, public.quiz_attempts
  from anon, authenticated;

grant usage on schema public to authenticated;

-- Read-only for the app: plan and usage, plus generated content.
grant select on public.profiles to authenticated;
grant select on public.usage to authenticated;
grant select on public.decks to authenticated;
grant select on public.quiz_questions to authenticated;

-- Owner can insert and delete their own documents.
grant select, insert, delete on public.documents to authenticated;

-- Cards: read all columns; update only the SM-2 scheduling columns.
grant select on public.cards to authenticated;
grant update (ease, interval, reps, due) on public.cards to authenticated;

-- Quiz attempts: read and record the owner's own attempts.
grant select, insert on public.quiz_attempts to authenticated;
