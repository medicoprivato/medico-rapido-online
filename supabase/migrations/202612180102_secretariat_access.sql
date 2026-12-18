begin;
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
commit;
