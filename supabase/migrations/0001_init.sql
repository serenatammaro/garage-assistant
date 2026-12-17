-- GarageAssistant — schema iniziale (multi-tenant)
-- Runs unchanged on PGlite (local/demo) and on Supabase Postgres (production).
-- Every business table carries tenant_id and is protected by RLS (see 0002_rls.sql).

-- gen_random_uuid() is built into Postgres >= 13 (no extension needed)

-- ---------------------------------------------------------------- tenancy
create table tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  name text not null,
  business_type text not null default 'officina',
  timezone text not null default 'Europe/Rome',
  locale text not null default 'it',
  phone text,
  whatsapp text,
  email text,
  address text,
  city text,
  logo_url text,
  brand_color text not null default '#1d4ed8',
  tagline text,
  description text,
  privacy_notice text,
  is_demo boolean not null default false,
  receptionist_enabled boolean not null default true,
  auto_booking_enabled boolean not null default true,
  receptionist_mode text not null default 'after_hours'
    check (receptionist_mode in ('unanswered', 'after_hours', 'full')),
  max_appointments_per_day int not null default 8 check (max_appointments_per_day between 0 and 200),
  min_lead_minutes int not null default 120,
  booking_horizon_days int not null default 21,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table app_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  display_name text not null,
  auth_subject text unique, -- Supabase Auth user id (production)
  created_at timestamptz not null default now()
);

create table memberships (
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null references app_users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'staff')),
  primary key (tenant_id, user_id)
);

create table employees (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  role text,
  phone text,
  active boolean not null default true
);

-- ---------------------------------------------------------------- schedule
-- weekday: 1 = Monday ... 7 = Sunday (ISO). No row = closed that day.
create table opening_hours (
  tenant_id uuid not null references tenants(id) on delete cascade,
  weekday int not null check (weekday between 1 and 7),
  opens time not null,
  closes time not null,
  break_start time,
  break_end time,
  primary key (tenant_id, weekday),
  check (closes > opens),
  check ((break_start is null) = (break_end is null)),
  check (break_start is null or (break_start > opens and break_end < closes and break_end > break_start))
);

create table closures (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  reason text,
  check (ends_on >= starts_on)
);

create table blocked_periods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text,
  check (ends_at > starts_at)
);

create table resources (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  quantity int not null default 1 check (quantity between 0 and 50),
  unique (tenant_id, code)
);

create table services (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  description text,
  keywords text[] not null default '{}',
  duration_minutes int not null check (duration_minutes between 5 and 2400),
  slot_interval_minutes int not null default 30 check (slot_interval_minutes between 5 and 240),
  auto_booking boolean not null default false,
  requires_approval boolean not null default true,
  max_per_day int check (max_per_day is null or max_per_day >= 0),
  resource_id uuid references resources(id) on delete set null,
  dropoff_required boolean not null default true,
  collection_note text,
  requires_plate boolean not null default false,
  is_demo_value boolean not null default false,
  active boolean not null default true,
  sort int not null default 0,
  unique (tenant_id, code)
);

-- ---------------------------------------------------------------- customers
create table customers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text,
  phone text,
  email text,
  notes text,
  created_at timestamptz not null default now()
);
create index customers_phone on customers(tenant_id, phone);

create table vehicles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  customer_id uuid references customers(id) on delete cascade,
  make text,
  model text,
  plate text,
  year int,
  mileage int,
  created_at timestamptz not null default now()
);
create index vehicles_plate on vehicles(tenant_id, plate);

-- ---------------------------------------------------------------- bookings
-- Source of truth for bookings: this table. External calendars are synced from it.
create table appointments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  customer_id uuid references customers(id) on delete set null,
  vehicle_id uuid references vehicles(id) on delete set null,
  service_id uuid not null references services(id),
  starts_at timestamptz not null,           -- vehicle drop-off
  work_ends_at timestamptz not null,        -- end of estimated labour (resource occupation)
  collection_note text,                     -- indicative pick-up (never a promise)
  status text not null default 'confirmed'
    check (status in ('pending', 'confirmed', 'cancelled', 'completed', 'no_show')),
  pending_reason text,
  source text not null check (source in ('phone', 'whatsapp', 'web', 'manual')),
  notes text,
  idempotency_key text,
  calendar_sync_status text not null default 'not_required'
    check (calendar_sync_status in ('not_required', 'pending', 'synced', 'failed')),
  external_event_id text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  check (work_ends_at > starts_at),
  unique (tenant_id, idempotency_key)
);
create index appointments_day on appointments(tenant_id, starts_at);

-- ---------------------------------------------------------------- interactions
create table interactions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  channel text not null check (channel in ('phone', 'whatsapp', 'web', 'manual', 'system')),
  customer_id uuid references customers(id) on delete set null,
  external_ref text,
  caller_number text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds int,
  category text,
  summary text,
  outcome text check (outcome in ('booked', 'pending_booking', 'callback', 'urgent', 'info', 'cancelled', 'modified', 'failed', 'incomplete', 'handover')),
  escalated boolean not null default false,
  resolution_status text not null default 'open' check (resolution_status in ('open', 'resolved')),
  appointment_id uuid references appointments(id) on delete set null,
  callback_id uuid,
  urgent_id uuid,
  state jsonb not null default '{}'::jsonb,
  agent text,
  is_demo boolean not null default false
);
create index interactions_started on interactions(tenant_id, started_at desc);
create unique index interactions_external on interactions(tenant_id, channel, external_ref) where external_ref is not null;

create table interaction_messages (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  interaction_id uuid not null references interactions(id) on delete cascade,
  role text not null check (role in ('customer', 'assistant', 'staff')),
  content text not null,
  created_at timestamptz not null default now()
);

create table interaction_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  interaction_id uuid not null references interactions(id) on delete cascade,
  type text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table callbacks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  customer_id uuid references customers(id) on delete set null,
  name text,
  phone text not null,
  vehicle_text text,
  reason text not null,
  summary text,
  channel text not null,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assigned_employee_id uuid references employees(id) on delete set null,
  status text not null default 'new' check (status in ('new', 'pending', 'in_progress', 'completed', 'cancelled')),
  resolution_notes text,
  remind_at timestamptz,
  reminded_at timestamptz,
  included_in_summary_at timestamptz,
  interaction_id uuid references interactions(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table urgent_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  customer_id uuid references customers(id) on delete set null,
  name text,
  phone text,
  location text,
  vehicle_text text,
  description text not null,
  danger_to_people boolean not null default false,
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  interaction_id uuid references interactions(id) on delete set null,
  notified_at timestamptz,
  notification_failed boolean not null default false,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

alter table interactions add constraint interactions_callback_fk foreign key (callback_id) references callbacks(id) on delete set null;
alter table interactions add constraint interactions_urgent_fk foreign key (urgent_id) references urgent_requests(id) on delete set null;

-- ---------------------------------------------------------------- notifications / messaging
create table notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  kind text not null check (kind in ('urgent', 'summary', 'callback_reminder', 'booking', 'system')),
  channel text not null check (channel in ('dashboard', 'whatsapp', 'sms', 'email', 'calendar')),
  recipient text,
  title text not null,
  body text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  error text,
  fallback_of uuid references notifications(id) on delete set null,
  related_type text,
  related_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- Messages sent to customers or owners through (mock or real) providers.
create table outbound_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  channel text not null,
  provider text not null,
  recipient text not null,
  body text not null,
  status text not null,
  provider_message_id text,
  error text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- integrations
create table integration_configs (
  tenant_id uuid not null references tenants(id) on delete cascade,
  kind text not null check (kind in ('calendar', 'telephony', 'whatsapp', 'ai', 'wms', 'sms', 'email')),
  provider text not null,
  enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb,       -- non-secret settings only
  secrets_encrypted text,                          -- AES-256-GCM, key in server env
  updated_at timestamptz not null default now(),
  primary key (tenant_id, kind)
);

create table calendar_sandbox_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  source_appointment_id uuid,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- reliability / audit / usage
create table webhook_events (
  provider text not null,
  event_id text not null,
  tenant_id uuid references tenants(id) on delete cascade,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);

create table audit_log (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  actor_type text not null check (actor_type in ('user', 'ai', 'system', 'customer')),
  actor_id text,
  action text not null,
  entity text,
  entity_id text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table usage_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  kind text not null check (kind in ('ai_request', 'ai_input_tokens', 'ai_output_tokens', 'phone_minutes', 'whatsapp_message', 'sms', 'email')),
  quantity numeric not null,
  cost_estimate_eur numeric not null default 0,
  provider text,
  created_at timestamptz not null default now()
);

create table scheduled_job_runs (
  tenant_id uuid not null references tenants(id) on delete cascade,
  job text not null,
  run_key text not null,
  ran_at timestamptz not null default now(),
  primary key (tenant_id, job, run_key)
);

create table schema_migrations (version text primary key, applied_at timestamptz not null default now());
