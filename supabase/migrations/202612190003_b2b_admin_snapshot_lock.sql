begin;
create or replace function public.b2b_admin_snapshot() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from pharmacy.admins where user_id=auth.uid()) then raise exception 'Unauthorized' using errcode='42501'; end if;
 return jsonb_build_object('pharmacies',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'plan',plan,'active',active,'quota',quota)),'[]'::jsonb) from pharmacy.pharmacies),'companies',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'plan',plan,'active',active,'quota',quota)),'[]'::jsonb) from pharmacy.companies),'doctors',(select coalesce(jsonb_agg(jsonb_build_object('id',user_id,'name',name,'active',active)),'[]'::jsonb) from pharmacy.doctors),'total',(select count(*) from pharmacy.requests),'late',(select count(*) from pharmacy.requests where status in ('submitted','assigned') and due_at<now()));
end $$;
revoke all on function public.b2b_admin_snapshot() from public,anon;
grant execute on function public.b2b_admin_snapshot() to authenticated;
-- Prevent bypassing the disabled Vercel service through direct public RPCs.
revoke execute on function public.b2b_submit(jsonb),public.b2b_claim(uuid),public.b2b_complete(uuid,text),public.b2b_enroll(text),public.b2b_admin_manage(text,jsonb) from authenticated;
commit;