-- StudyForge core schema (M1)
create extension if not exists pgcrypto;

-- Plan catalog. Read-only to the app.
-- Weekly upload limits are enforced by the generate function (M3) using
-- usage.uploads for the current ISO week (period_week, e.g. 2026-W53).
create table if not exists public.plans (
  id text primary key,
  name text not null,
  weekly_upload_limit integer not null check (weekly_upload_limit > 0),
  max_file_bytes bigint not null check (max_file_bytes > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Free tier: 3 uploads per ISO week, 10 MB per file.
-- Pro limits are not defined yet; add the row when the spec sets them (M5).
insert into public.plans (id, name, weekly_upload_limit, max_file_bytes) values
  ('free', 'Free', 3, 10485760)
on conflict (id) do nothing;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Current plan per user. Read-only to the app; changed only by server-side
-- code using the service role (subscription webhooks, M5).
create table if not exists public.user_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id),
  revenuecat_customer_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Weekly usage counters. Read-only to the app; incremented only by the
-- ingest function via increment_weekly_uploads() (service role).
create table if not exists public.usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  period_week text not null check (period_week ~ '^[0-9]{4}-W[0-9]{2}$'),
  uploads integer not null default 0 check (uploads >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, period_week)
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  file_name text not null,
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0),
  storage_path text not null unique,
  status text not null default 'uploaded'
    check (status in ('uploaded', 'processing', 'ready', 'failed')),
  extracted_text text,
  chunk_count integer not null default 0 check (chunk_count >= 0),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists documents_user_created_idx
  on public.documents (user_id, created_at desc);

create table if not exists public.document_chunks (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.documents(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  content text not null,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);

create index if not exists document_chunks_user_idx
  on public.document_chunks (user_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists plans_updated_at on public.plans;
create trigger plans_updated_at before update on public.plans
  for each row execute function public.set_updated_at();

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists user_plans_updated_at on public.user_plans;
create trigger user_plans_updated_at before update on public.user_plans
  for each row execute function public.set_updated_at();

drop trigger if exists usage_updated_at on public.usage;
create trigger usage_updated_at before update on public.usage
  for each row execute function public.set_updated_at();

drop trigger if exists documents_updated_at on public.documents;
create trigger documents_updated_at before update on public.documents
  for each row execute function public.set_updated_at();

-- Give every new user a profile and the free plan.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;

  insert into public.user_plans (user_id, plan_id)
  values (new.id, 'free')
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Atomic weekly upload counter, called only by the ingest function (service role).
create or replace function public.increment_weekly_uploads(p_user_id uuid, p_week text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.usage (user_id, period_week, uploads)
  values (p_user_id, p_week, 1)
  on conflict (user_id, period_week)
  do update set uploads = public.usage.uploads + 1
  returning uploads into v_count;

  return v_count;
end;
$$;

revoke all on function public.increment_weekly_uploads(uuid, text) from public, anon, authenticated;
grant execute on function public.increment_weekly_uploads(uuid, text) to service_role;

-- Row level security
alter table public.plans enable row level security;
alter table public.profiles enable row level security;
alter table public.user_plans enable row level security;
alter table public.usage enable row level security;
alter table public.documents enable row level security;
alter table public.document_chunks enable row level security;

drop policy if exists "plans are readable" on public.plans;
create policy "plans are readable" on public.plans
  for select to authenticated using (true);

drop policy if exists "profiles are readable by owner" on public.profiles;
create policy "profiles are readable by owner" on public.profiles
  for select to authenticated using (auth.uid() = id);

-- user_plans and usage: SELECT-only for the owner. No write policies exist,
-- and the grants below give the app no write privilege either.
drop policy if exists "user plans are readable by owner" on public.user_plans;
create policy "user plans are readable by owner" on public.user_plans
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "usage is readable by owner" on public.usage;
create policy "usage is readable by owner" on public.usage
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "documents are selectable by owner" on public.documents;
create policy "documents are selectable by owner" on public.documents
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "documents are insertable by owner" on public.documents;
create policy "documents are insertable by owner" on public.documents
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and storage_path like auth.uid()::text || '/%'
    and status = 'uploaded'
    and extracted_text is null
    and chunk_count = 0
    and error is null
  );

drop policy if exists "documents are deletable by owner" on public.documents;
create policy "documents are deletable by owner" on public.documents
  for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "chunks are selectable by owner" on public.document_chunks;
create policy "chunks are selectable by owner" on public.document_chunks
  for select to authenticated using (auth.uid() = user_id);

-- Explicit grants. Supabase's default privileges give anon and authenticated
-- broad access to new public tables, so revoke everything first, then grant
-- only what the app needs.
revoke all on public.plans, public.profiles, public.user_plans, public.usage,
  public.documents, public.document_chunks from anon, authenticated;

grant usage on schema public to authenticated;

-- Read-only catalog and account data for the signed-in user.
grant select on public.plans to authenticated;
grant select on public.profiles to authenticated;
grant select on public.user_plans to authenticated;
grant select on public.usage to authenticated;

-- Documents: the owner can list, add (upload metadata) and remove their own rows.
-- Status, text and chunk fields are written only by ingest (service role).
grant select, insert, delete on public.documents to authenticated;

grant select on public.document_chunks to authenticated;
