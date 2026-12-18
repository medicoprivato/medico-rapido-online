begin;
create table pharmacy.billing_accounts(organization_id uuid primary key references pharmacy.organizations(id), stripe_customer_id text not null unique, stripe_subscription_id text unique, plan_code text references pharmacy.plans(code), updated_at timestamptz not null default now());
create table pharmacy.billing_events(event_id text primary key, event_type text not null, received_at timestamptz not null default now());
alter table pharmacy.billing_accounts enable row level security;
alter table pharmacy.billing_accounts force row level security;
alter table pharmacy.billing_events enable row level security;
alter table pharmacy.billing_events force row level security;
revoke all on pharmacy.billing_accounts,pharmacy.billing_events from public,anon,authenticated;
create or replace function pharmacy.complete_request(p_request uuid,p_document uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); v uuid;
begin
if u is null or not exists(select 1 from pharmacy.clinicians where user_id=u and active) then raise exception 'Access denied'; end if;
if not exists(select 1 from pharmacy.documents where id=p_document and request_id=p_request and kind='signed_report') then raise exception 'Verified report required'; end if;
update pharmacy.requests set status='completed',completed_at=now() where id=p_request and assigned_to=u and status='assigned' returning id into v;
if v is null then raise exception 'Request unavailable'; end if;
insert into pharmacy.audit(actor,request_id,action) values(u,v,'completed');
return v;
end $$;
revoke all on function pharmacy.complete_request(uuid,uuid) from public,anon,authenticated;
-- No storage bucket, live billing or client grants are enabled by this migration.
-- Trusted backend must verify uploaded report integrity and signature before inserting document metadata.
commit;
