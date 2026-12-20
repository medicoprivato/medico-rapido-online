-- Videovisita breve: il medico assegnato avvia una stanza video riservata; la vede solo chi può leggere la richiesta.
alter table pharmacy.requests add column if not exists video_room text;

create or replace function public.b2b_video_start(p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); room text;
begin
 if actor is null or not exists(select 1 from pharmacy.doctors d where d.user_id=actor and d.active) then raise exception 'Unauthorized' using errcode='42501'; end if;
 update pharmacy.requests
    set video_room=coalesce(video_room,'MedicoSubito-'||replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-',''))
  where id=p_id and status='assigned' and assigned_to=actor
  returning video_room into room;
 if room is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 insert into pharmacy.request_events(request_id,actor,event) values(p_id,actor,'video_started');
 return 'https://meet.jit.si/'||room;
end $$;

create or replace function public.b2b_video_link(p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare room text;
begin
 perform public.b2b_detail(p_id); -- stessa autorizzazione e registro accessi della scheda
 select video_room into room from pharmacy.requests where id=p_id and status='assigned';
 if room is null then return null; end if;
 return 'https://meet.jit.si/'||room;
end $$;

revoke all on function public.b2b_video_start(uuid) from public, anon;
revoke all on function public.b2b_video_link(uuid) from public, anon;
grant execute on function public.b2b_video_start(uuid) to authenticated;
grant execute on function public.b2b_video_link(uuid) to authenticated;
