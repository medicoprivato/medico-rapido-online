begin;
create or replace function pharmacy.claim_request(p_request uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); v uuid;
begin
if u is null or not exists(select 1 from pharmacy.clinicians where user_id=u and active) then raise exception 'Access denied'; end if;
update pharmacy.requests set assigned_to=u,status='assigned' where id=p_request and status='submitted' and assigned_to is null returning id into v;
if v is null then raise exception 'Request unavailable'; end if;
insert into pharmacy.audit(actor,request_id,action) values(u,v,'assigned');
return v;
end $$;
create or replace function pharmacy.request_status(p_location uuid) returns table(request_id uuid,submitted_at timestamptz,due_at timestamptz,status text) language sql security definer set search_path='' as $$
select r.id,r.submitted_at,r.due_at,r.status from pharmacy.requests r join pharmacy.memberships m on m.organization_id=r.organization_id and m.user_id=auth.uid() where r.location_id=p_location and (m.location_id=r.location_id or (m.role='manager' and m.location_id is null)) order by r.submitted_at desc;
$$;
create or replace function pharmacy.assigned_requests() returns table(request_id uuid,due_at timestamptz,clinical_data jsonb) language sql security definer set search_path='' as $$
select r.id,r.due_at,r.clinical_data from pharmacy.requests r join pharmacy.clinicians c on c.user_id=r.assigned_to and c.active where r.assigned_to=auth.uid() and r.status='assigned' order by r.due_at;
$$;
revoke all on function pharmacy.claim_request(uuid) from public,anon,authenticated;
revoke all on function pharmacy.request_status(uuid) from public,anon,authenticated;
revoke all on function pharmacy.assigned_requests() from public,anon,authenticated;
-- Access remains disabled pending integration tests and clinical assignment policy review.
commit;
