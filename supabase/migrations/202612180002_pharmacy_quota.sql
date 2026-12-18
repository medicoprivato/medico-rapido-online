begin;
create or replace function pharmacy.submit_request(p_location uuid,p_clinical jsonb,p_consent_version text,p_consent_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_org uuid; v_period uuid; v_request uuid;
begin
if v_user is null then raise exception 'Authentication required'; end if;
if p_clinical is null or jsonb_typeof(p_clinical) <> 'object' or octet_length(p_clinical::text)>65536 then raise exception 'Invalid request'; end if;
if p_consent_version is null or length(trim(p_consent_version))=0 or p_consent_at is null or p_consent_at>now() then raise exception 'Consent required'; end if;
select l.organization_id into v_org from pharmacy.locations l join pharmacy.memberships m on m.organization_id=l.organization_id and m.user_id=v_user where l.id=p_location and (m.location_id=l.id or (m.role='manager' and m.location_id is null));
if v_org is null then raise exception 'Access denied'; end if;
select id into v_period from pharmacy.periods where organization_id=v_org and active and starts_at<=now() and ends_at>now() order by starts_at desc limit 1 for update;
if v_period is null then raise exception 'No active subscription'; end if;
update pharmacy.periods set used=used+1 where id=v_period and used<quota;
if not found then raise exception 'Quota exhausted'; end if;
insert into pharmacy.requests(organization_id,location_id,period_id,created_by,due_at,clinical_data,consent_version,consent_at) values(v_org,p_location,v_period,v_user,now()+interval '24 hours',p_clinical,p_consent_version,p_consent_at) returning id into v_request;
insert into pharmacy.audit(actor,request_id,action) values(v_user,v_request,'submitted');
return v_request;
end; $$;
revoke all on function pharmacy.submit_request(uuid,jsonb,text,timestamptz) from public,anon,authenticated;
-- Deliberately not exposed until consent validation, idempotency, authorization and integration tests pass.
commit;
