begin;
create or replace function public.b2b_complete(p_id uuid,p_pdf_key text) returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); affected uuid;
begin
 perform pharmacy.require_enabled();
 if actor is null or p_pdf_key is distinct from ('responses/'||p_id::text||'.pdf') then raise exception 'Unauthorized' using errcode='42501'; end if;
 if not exists(select 1 from pharmacy.doctors d where d.user_id=actor and d.active) then raise exception 'Unauthorized' using errcode='42501'; end if;
 if not exists(select 1 from storage.objects where bucket_id='b2b-private' and name=p_pdf_key and metadata->>'mimetype'='application/pdf' and (metadata->>'size')::bigint>0) then raise exception 'PDF missing'; end if;
 update pharmacy.requests set status='completed',completed_at=now() where id=p_id and status='assigned' and assigned_to=actor returning id into affected;
 if affected is null then return false; end if;
 insert into pharmacy.responses(request_id,doctor_id,pdf_key) values(affected,actor,p_pdf_key);
 insert into pharmacy.request_events(request_id,actor,event) values(affected,actor,'completed');
 return true;
end $$;
grant execute on function public.b2b_complete(uuid,text) to authenticated;
do $$ declare definition text; begin
 select pg_get_functiondef('public.b2b_identity()'::regprocedure) into definition;
 definition:=replace(definition,'''name'',d.name)', '''name'',d.name,''medical_order'',d.medical_order,''registration'',d.registration)');
 execute definition;
end $$;
commit;