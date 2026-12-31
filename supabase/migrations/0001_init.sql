-- StudyForge core schema (M1)
create extension if not exists pgcrypto;

-- Subscription catalog. Read-only to the app; entitlements are enforced server-side.
create table if not exists public.plans (
  id text primary key,
  name text not null,
  monthly_document_limit integer not null check (monthly_document_limit > 0),
  max_file_bytes bigint not null check (max_file_bytes > 0),
  created_at timestamptz not null default now()
);

insert into public.plans (id, name, monthly_document_limit, max_file_bytes) values
  ('free', 'Free', 10, 10485760),
  ('pro', 'Pro', 500, 52428800)
on conflict (id) do nothing;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Current plan per user. Read-only to the app; updated by subscription webhooks (M5).
create table if not exists public.user_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id),
  revenuecat_customer_id text,
  updated_at timestamptz not null default now()
);

-- Monthly usage counters. Read-only to the app; incremented by the ingest function.
create table if not exists public.usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  period_month text not null check (period_month ~ '^[0-9]{4}-[0-9]{2}$'),
  documents_ingested integer not null default 0 check (documents_ingested >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, period_month)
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

-- Atomic usage counter used only by the ingest edge function (service role).
create or replace function public.increment_document_usage(p_user_id uuid, p_month text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.usage (user_id, period_month, documents_ingested)
  values (p_user_id, p_month, 1)
  on conflict (user_id, period_month)
  do update set
    documents_ingested = public.usage.documents_ingested + 1,
    updated_at = now()
  returning documents_ingested into v_count;

  return v_count;
end;
$$;

revoke all on function public.increment_document_usage(uuid, text) from public, anon, authenticated;
grant execute on function public.increment_document_usage(uuid, text) to service_role;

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

-- plan and usage are deliberately SELECT-only for the app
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

grant usage on schema public to authenticated;
grant select on public.plans, public.profiles, public.user_plans, public.usage,
  public.documents, public.document_chunks to authenticated;
grant insert, delete on public.documents to authenticated;
