begin;
create schema if not exists pharmacy;
revoke all on schema pharmacy from public,anon,authenticated;
create table pharmacy.pharmacies(id uuid primary key default gen_random_uuid(),name text not null,city text not null,province text not null,plan text not null check(plan in ('Base','Standard','Plus','Premium','Catena')),quota integer not null check(quota>0),active boolean not null default false,contract_date date);
create table pharmacy.pharmacy_users(user_id uuid primary key references auth.users(id),pharmacy_id uuid not null references pharmacy.pharmacies(id));
create table pharmacy.doctors(user_id uuid primary key references auth.users(id),name text not null,medical_order text not null,registration text not null,phone text,telegram_chat_id text,active boolean not null default false);
create table pharmacy.admins(user_id uuid primary key references auth.users(id));
create table pharmacy.shifts(id uuid primary key default gen_random_uuid(),doctor_id uuid not null references pharmacy.doctors(user_id),starts_at timestamptz not null,ends_at timestamptz not null,check(ends_at>starts_at));
create table pharmacy.requests(id uuid primary key default gen_random_uuid(),pharmacy_id uuid not null references pharmacy.pharmacies(id),created_by uuid not null references auth.users(id),clinical jsonb not null,consent_at timestamptz not null,consent_version text not null,priority boolean not null default false,submitted_at timestamptz not null default now(),notify_at timestamptz not null,due_at timestamptz not null,assigned_to uuid references pharmacy.doctors(user_id),assigned_at timestamptz,completed_at timestamptz,status text not null default 'submitted' check(status in ('submitted','assigned','completed','cancelled')));
create table pharmacy.request_events(id bigint generated always as identity primary key,request_id uuid not null references pharmacy.requests(id),actor uuid references auth.users(id),event text not null,created_at timestamptz not null default now());
create table pharmacy.responses(request_id uuid primary key references pharmacy.requests(id),doctor_id uuid not null references pharmacy.doctors(user_id),pdf_key text not null unique,created_at timestamptz not null default now());
create table pharmacy.attachments(id uuid primary key default gen_random_uuid(),request_id uuid not null references pharmacy.requests(id),object_key text not null unique,bytes integer not null check(bytes>0 and bytes<=10485760),created_at timestamptz not null default now());
create table pharmacy.notification_outbox(id bigint generated always as identity primary key,request_id uuid not null references pharmacy.requests(id),recipient uuid not null references auth.users(id),kind text not null,channel text not null check(channel in ('email','telegram')),created_at timestamptz not null default now(),sent_at timestamptz,unique(request_id,recipient,kind,channel));
create index on pharmacy.requests(status,notify_at,due_at);
create index on pharmacy.requests(pharmacy_id,submitted_at);
do $$ declare t text; begin foreach t in array array['pharmacies','pharmacy_users','doctors','admins','shifts','requests','request_events','responses','attachments','notification_outbox'] loop execute format('alter table pharmacy.%I enable row level security',t); execute format('alter table pharmacy.%I force row level security',t); end loop; end $$;
revoke all on all tables in schema pharmacy from public,anon,authenticated;
revoke all on all sequences in schema pharmacy from public,anon,authenticated;
-- Fail closed until authorized RPCs and storage policies are installed.

-- Atomic claim, restricted to active doctors currently on duty.
create function pharmacy.claim_request(p_request uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); claimed uuid;
begin
 if actor is null or not exists(select 1 from pharmacy.doctors d join pharmacy.shifts s on s.doctor_id=d.user_id where d.user_id=actor and d.active and now()>=s.starts_at and now()<s.ends_at) then raise exception 'Unauthorized'; end if;
 update pharmacy.requests set assigned_to=actor,assigned_at=now(),status='assigned' where id=p_request and status='submitted' and assigned_to is null and notify_at<=now() returning id into claimed;
 if claimed is null then return false; end if;
 insert into pharmacy.request_events(request_id,actor,event) values(claimed,actor,'assigned');
 return true;
end $$;
revoke all on function pharmacy.claim_request(uuid) from public,anon,authenticated;
-- Expose only after integration tests and explicit API schema configuration.
create function pharmacy.my_requests() returns table(id uuid,status text,priority boolean,submitted_at timestamptz,due_at timestamptz)
language sql stable security definer set search_path='' as $$
 select r.id,r.status,r.priority,r.submitted_at,r.due_at from pharmacy.requests r join pharmacy.pharmacy_users u on u.pharmacy_id=r.pharmacy_id join pharmacy.pharmacies p on p.id=u.pharmacy_id where u.user_id=auth.uid() and p.active order by r.submitted_at desc
$$;
revoke all on function pharmacy.my_requests() from public,anon,authenticated;

create table pharmacy.companies(id uuid primary key default gen_random_uuid(),name text not null,plan text not null check(plan in ('Piccola','Media','Grande','Personalizzato')),employee_limit integer not null check(employee_limit>0),quota integer not null check(quota>0),active boolean not null default false,code_hash text unique);
create table pharmacy.company_users(user_id uuid primary key references auth.users(id),company_id uuid not null references pharmacy.companies(id));
create table pharmacy.employees(user_id uuid primary key references auth.users(id),company_id uuid not null references pharmacy.companies(id));
alter table pharmacy.requests alter column pharmacy_id drop not null;
alter table pharmacy.requests add column company_id uuid references pharmacy.companies(id);
alter table pharmacy.requests add constraint request_owner check ((pharmacy_id is null) <> (company_id is null));
alter table pharmacy.pharmacies add column vat_number text, add column address text;
create table pharmacy.monthly_usage(id uuid primary key default gen_random_uuid(),pharmacy_id uuid references pharmacy.pharmacies(id),company_id uuid references pharmacy.companies(id),month_start date not null,used integer not null default 0 check(used>=0),check((pharmacy_id is null) <> (company_id is null)),unique nulls not distinct(pharmacy_id,company_id,month_start));
do $ declare t text; begin foreach t in array array['companies','company_users','employees','monthly_usage'] loop execute format('alter table pharmacy.%I enable row level security',t); execute format('alter table pharmacy.%I force row level security',t); end loop; end $;
revoke all on all tables in schema pharmacy from public,anon,authenticated;
commit;
