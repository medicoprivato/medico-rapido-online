begin;
create or replace function pharmacy.record_paid_period(p_event text,p_org uuid,p_customer text,p_subscription text,p_plan text,p_start timestamptz,p_end timestamptz) returns boolean language plpgsql security definer set search_path='' as $$
declare q integer; existing pharmacy.periods%rowtype;
begin
if p_event is null or p_start is null or p_end is null or p_end<=p_start then raise exception 'Invalid event'; end if;
perform 1 from pharmacy.billing_accounts where organization_id=p_org and stripe_customer_id=p_customer and stripe_subscription_id=p_subscription and plan_code=p_plan for update;
if not found then raise exception 'Billing account mismatch'; end if;
select quota into q from pharmacy.plans where code=p_plan;
if q is null then raise exception 'Invalid plan'; end if;
insert into pharmacy.billing_events(event_id,event_type) values(p_event,'invoice.paid') on conflict do nothing;
if not found then return false; end if;
select * into existing from pharmacy.periods where organization_id=p_org and starts_at=p_start for update;
if found then
 if existing.ends_at<>p_end or existing.quota<>q then raise exception 'Period mismatch'; end if;
 return false;
end if;
if exists(select 1 from pharmacy.periods where organization_id=p_org and starts_at<p_end and ends_at>p_start) then raise exception 'Overlapping period'; end if;
insert into pharmacy.periods(organization_id,starts_at,ends_at,quota,active) values(p_org,p_start,p_end,q,true);
return true;
end $$;
revoke all on function pharmacy.record_paid_period(text,uuid,text,text,text,timestamptz,timestamptz) from public,anon,authenticated;
-- Trusted server only after signed invoice verification; no grants or deployment here.
commit;
