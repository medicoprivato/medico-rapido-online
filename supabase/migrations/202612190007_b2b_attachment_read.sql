begin;
create or replace function public.b2b_attachment_list(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform pharmacy.require_enabled();
 perform public.b2b_detail(p_id);
 return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'bytes',bytes)),'[]'::jsonb) from pharmacy.attachments where request_id=p_id);
end $$;
create or replace function public.b2b_attachment_key(p_id uuid,p_attachment uuid) returns text language plpgsql security definer set search_path='' as $$
declare k text;
begin
 perform pharmacy.require_enabled();
 perform public.b2b_detail(p_id);
 select object_key into k from pharmacy.attachments where request_id=p_id and id=p_attachment;
 if k is null then raise exception 'Not found'; end if;
 insert into pharmacy.request_events(request_id,actor,event) values(p_id,auth.uid(),'attachment_read');
 return k;
end $$;
revoke all on function public.b2b_attachment_list(uuid),public.b2b_attachment_key(uuid,uuid) from public,anon;
grant execute on function public.b2b_attachment_list(uuid),public.b2b_attachment_key(uuid,uuid) to authenticated;
commit;