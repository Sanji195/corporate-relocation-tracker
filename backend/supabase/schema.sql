create extension if not exists pgcrypto;

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  plan text not null default 'ENTERPRISE',
  created_at timestamptz not null default now()
);

create table if not exists public.expatriates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  employee_id text not null,
  full_name text not null,
  email text not null,
  origin_country text not null,
  host_country text not null,
  city text not null,
  department text not null default 'Engineering',
  job_title text not null default 'Specialist',
  status text not null default 'ACTIVE',
  schengen_used_days integer not null default 0,
  budget_housing numeric not null default 18000,
  budget_flights numeric not null default 4500,
  budget_shipping numeric not null default 9000,
  budget_settling numeric not null default 3500,
  created_at timestamptz not null default now()
);

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  expatriate_id uuid references public.expatriates(id) on delete set null,
  email text not null unique,
  full_name text not null,
  password_hash text not null,
  role text not null check (role in ('ADMIN', 'USER')),
  created_at timestamptz not null default now()
);

create table if not exists public.work_permits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  expatriate_id uuid not null references public.expatriates(id) on delete cascade,
  permit_type text not null,
  permit_number text not null,
  issuing_country text not null,
  expiry_date timestamptz not null,
  status text not null default 'EXPIRING_SOON',
  cos_assigned boolean not null default false,
  medical_completed boolean not null default false,
  biometrics_done boolean not null default false,
  submitted_to_govt boolean not null default false,
  counsel_notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.travel_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  expatriate_id uuid not null references public.expatriates(id) on delete cascade,
  country text not null,
  entry_date date not null,
  exit_date date not null,
  duration_days integer not null check (duration_days > 0),
  tax_year integer not null,
  purpose text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.expense_claims (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  expatriate_id uuid not null references public.expatriates(id) on delete cascade,
  title text not null,
  category text not null,
  vendor text not null,
  currency text not null default 'USD',
  amount numeric not null check (amount > 0),
  amount_usd numeric not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REIMBURSED', 'REJECTED')),
  receipt_path text,
  created_at timestamptz not null default now()
);

create table if not exists public.daily_activities (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  scheduled_time text not null default '09:30 AM',
  owner text not null default 'Ops Lead',
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  dept text not null,
  lead text not null,
  sla text not null,
  note text not null default '',
  status text not null default 'SYNCED' check (status in ('SYNCED', 'ACTION_NEEDED')),
  created_at timestamptz not null default now()
);

create table if not exists public.partners (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  type text not null check (type in ('Client', 'Vendor', 'Partner')),
  category text not null,
  sla text not null default '99.5%',
  status text not null default 'IN_PROGRESS' check (status in ('VERIFIED', 'IN_PROGRESS')),
  created_at timestamptz not null default now()
);

create table if not exists public.ops_tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  subtitle text not null default '',
  assignee text not null default 'Ops Admin',
  due text not null default 'Today',
  priority text not null default 'MEDIUM' check (priority in ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')),
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.incidents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  code text not null,
  title text not null,
  severity text not null check (severity in ('P0', 'P1', 'P2')),
  status text not null default 'ESCALATED' check (status in ('ESCALATED', 'IN_RESOLUTION', 'RESOLVED')),
  owner text not null default 'Ops Command',
  created_at timestamptz not null default now()
);

create table if not exists public.sops (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  code text not null,
  title text not null,
  version text not null default 'v1.0',
  compliance text not null default '100%',
  created_at timestamptz not null default now()
);

create table if not exists public.cx_tickets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  code text not null,
  client_name text not null,
  topic text not null,
  sentiment text not null default 'Pending',
  status text not null default 'ACTIVE_SLA' check (status in ('ACTIVE_SLA', 'RESOLVED')),
  created_at timestamptz not null default now()
);

create table if not exists public.vault_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  expatriate_id uuid not null references public.expatriates(id) on delete cascade,
  name text not null,
  meta text not null default 'Pending upload',
  storage_path text,
  status text not null default 'UPLOAD_NEEDED' check (status in ('UPLOAD_NEEDED', 'VERIFIED')),
  created_at timestamptz not null default now()
);

create table if not exists public.settling_checklist (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  expatriate_id uuid not null references public.expatriates(id) on delete cascade,
  task text not null,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.cost_projections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  city text not null,
  tier text not null,
  family text not null,
  base_salary numeric not null,
  tax_equalized boolean not null default true,
  direct_subtotal numeric not null,
  tax_gross_up numeric not null,
  grand_total numeric not null,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  type text not null default 'INFO' check (type in ('CRITICAL', 'WARNING', 'INFO')),
  title text not null,
  body text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid,
  actor_email text not null,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_users_org on public.users(org_id);
create index if not exists idx_expats_org on public.expatriates(org_id);
create index if not exists idx_permits_expat on public.work_permits(expatriate_id);
create index if not exists idx_travel_expat on public.travel_logs(expatriate_id);
create index if not exists idx_claims_expat on public.expense_claims(expatriate_id);
create index if not exists idx_tasks_org on public.ops_tasks(org_id);
create index if not exists idx_partners_org on public.partners(org_id);
create index if not exists idx_audit_org on public.audit_logs(org_id, created_at desc);

do $$
declare
  t text;
begin
  foreach t in array array[
    'organizations','users','expatriates','work_permits','travel_logs',
    'expense_claims','daily_activities','departments','partners','ops_tasks',
    'incidents','sops','cx_tickets','vault_documents','settling_checklist',
    'cost_projections','notifications','audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security;', t);
  end loop;
end $$;
