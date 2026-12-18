begin;
create schema if not exists pharmacy;
revoke all on schema pharmacy from public, anon, authenticated;
create table pharmacy.organizations(id uuid primary key default gen_random_uuid(), name text not null, created_at timestamptz not null default now());
create table pharmacy.locations(id uuid primary key default gen_random_uuid(), organization_id uuid not null references pharmacy.organizations(id), name text not null);
create table pharmacy.memberships(user_id uuid not null references auth.users(id), organization_id uuid not null references pharmacy.organizations(id), location_id uuid references pharmacy.locations(id), role text not null check(role in ('pharmacist','manager')), primary key(user_id,organization_id));
create table pharmacy.clinicians(user_id uuid primary key references auth.users(id), registration text not null, active boolean not null default false);
create table pharmacy.plans(code text primary key, monthly_cents integer not null check(monthly_cents>0), quota integer not null check(quota>0), extra_cents integer not null check(extra_cents>0));
insert into pharmacy.plans values ('base',12900,8,1500),('standard',22900,15,1400),('plus',39900,30,1200);
create table pharmacy.periods(id uuid primary key default gen_random_uuid(), organization_id uuid not null references pharmacy.organizations(id), starts_at timestamptz not null, ends_at timestamptz not null, quota integer not null check(quota>=0), used integer not null default 0 check(used>=0 and used<=quota), active boolean not null default false, check(ends_at>starts_at), unique(organization_id,starts_at));
create table pharmacy.requests(id uuid primary key default gen_random_uuid(), organization_id uuid not null references pharmacy.organizations(id), location_id uuid not null references pharmacy.locations(id), period_id uuid not null references pharmacy.periods(id), created_by uuid not null references auth.users(id), assigned_to uuid references pharmacy.clinicians(user_id), submitted_at timestamptz not null default now(), due_at timestamptz not null, status text not null default 'submitted' check(status in ('submitted','assigned','completed','cancelled')), clinical_data jsonb not null, consent_version text not null, consent_at timestamptz not null, completed_at timestamptz);
create table pharmacy.documents(id uuid primary key default gen_random_uuid(), request_id uuid not null references pharmacy.requests(id), object_key text not null unique, kind text not null check(kind in ('attachment','signed_report')), created_at timestamptz not null default now());
create table pharmacy.audit(id bigint generated always as identity primary key, actor uuid references auth.users(id), request_id uuid references pharmacy.requests(id), action text not null, created_at timestamptz not null default now());
do $$ declare t text; begin foreach t in array array['organizations','locations','memberships','clinicians','plans','periods','requests','documents','audit'] loop execute format('alter table pharmacy.%I enable row level security',t); execute format('alter table pharmacy.%I force row level security',t); end loop; end $$;
revoke all on all tables in schema pharmacy from public, anon, authenticated;
revoke all on all sequences in schema pharmacy from public, anon, authenticated;
-- No client access until reviewed authorization RPCs, storage policies and integration tests exist.
commit;
