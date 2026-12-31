-- Media Backlog — migração inicial (Supabase / PostgreSQL)
-- Aplicar com: supabase db push  (ou copiar no SQL Editor do Supabase)
-- Projetos gratuitos do Supabase podem pausar após 1 semana de inatividade
-- e não têm backup automático: exporte seus dados em JSON/CSV regularmente.

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz default now()
);

create table if not exists media_references (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  external_id text not null,
  media_type text not null,
  title_snapshot text not null,
  cover_snapshot_url text,
  external_url text,
  created_at timestamptz default now(),
  unique (provider, external_id)
);

create table if not exists user_backlog (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  media_reference_id uuid not null references media_references(id) on delete cascade,
  status text not null default 'PLANNED'
    check (status in ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'ON_HOLD', 'DROPPED')),
  progress_current numeric default 0,
  progress_total numeric,
  progress_unit text,
  personal_rating numeric check (personal_rating is null or (personal_rating >= 0 and personal_rating <= 5)),
  notes text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (user_id, media_reference_id)
);
create index if not exists idx_user_backlog_user on user_backlog(user_id);
create index if not exists idx_user_backlog_status on user_backlog(user_id, status);

create table if not exists provider_cache (
  provider text not null,
  external_id text not null,
  payload jsonb not null,
  fetched_at timestamptz default now(),
  expires_at timestamptz not null,
  primary key (provider, external_id)
);

create table if not exists provider_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  provider text not null,
  external_account_id text,
  -- Credenciais OAuth criptografadas, usadas SOMENTE pelo backend (Worker).
  -- Nunca exponha este campo ao cliente.
  encrypted_credentials text,
  connected_at timestamptz default now(),
  unique (user_id, provider)
);

alter table profiles enable row level security;
alter table user_backlog enable row level security;
alter table provider_connections enable row level security;
-- media_references e provider_cache são dados de catálogo compartilhados:
-- leitura pública, escrita só pelo backend (service role).
alter table media_references enable row level security;
alter table provider_cache enable row level security;

create policy "Users read own profile" on profiles
  for select to authenticated using (auth.uid() = id);
create policy "Users update own profile" on profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy "Users insert own profile" on profiles
  for insert to authenticated with check (auth.uid() = id);

create policy "Users access own backlog" on user_backlog
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users access own connections" on provider_connections
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Anyone reads media references" on media_references
  for select to anon, authenticated using (true);
create policy "Anyone reads provider cache" on provider_cache
  for select to anon, authenticated using (true);
