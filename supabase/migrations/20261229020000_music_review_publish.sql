-- Delivery objects live in a private bucket. Staff need to verify their own staged
-- objects and remove them when an operation is definitively rejected.
drop policy if exists music_staff_staged_read on storage.objects;
create policy music_staff_staged_read on storage.objects for select to authenticated
using (bucket_id='rp-music-public' and owner_id=(select auth.uid())::text
  and public.has_redplanet_role(array['administrator','editor']));

-- One locked decision per submitted song. The caller's own RLS applies to every write.
create or replace function public.rp_decide_music(
 p_submission uuid, p_version timestamptz, p_decision text, p_note text,
 p_audio text, p_cover text
) returns text language plpgsql security invoker set search_path=''
as $$
declare
 actor uuid := auth.uid();
 item public.music_submissions%rowtype;
 rid uuid;
 kind text;
begin
 if actor is null or not coalesce(public.has_redplanet_role(array['administrator','editor','moderator']),false) then
   raise exception 'Staff access required';
 end if;
 if p_decision is null or p_decision not in ('publish','needs_changes','rejected')
    or length(p_note)>4000 then raise exception 'Invalid decision or note'; end if;
 select * into item from public.music_submissions where id=p_submission for update;
 if not found or item.status not in ('submitted','rights_review','needs_changes')
    or item.updated_at is distinct from p_version then
   raise exception 'Submission changed. Refresh the queue.';
 end if;
 if p_decision <> 'publish' then
   if nullif(btrim(p_note),'') is null then raise exception 'A reviewer note is required'; end if;
 else
   if not coalesce(public.has_redplanet_role(array['administrator','editor']),false) or not item.rights_declaration
      or item.status='needs_changes' then raise exception 'Check publishing rights and submission status'; end if;
   if p_audio is null or p_audio !~ '^releases/[0-9a-f-]{36}[.](mp3|wav|m4a|aac|ogg|webm|flac|mp4)$'
      or not exists (select 1 from storage.objects where bucket_id='rp-music-public'
        and name=p_audio and owner_id=actor::text and (metadata->>'size')::bigint between 1 and 104857600
        and metadata->>'mimetype' in ('audio/mpeg','audio/wav','audio/mp4','audio/aac','audio/ogg','audio/webm','audio/flac'))
     then raise exception 'Approved delivery audio could not be verified'; end if;
   if p_cover is not null and (p_cover !~ '^artwork/[0-9a-f-]{36}[.](png|webp|jpe?g)$'
      or not exists (select 1 from storage.objects where bucket_id='rp-music-public'
        and name=p_cover and owner_id=actor::text and (metadata->>'size')::bigint between 1 and 8388608
        and metadata->>'mimetype' in ('image/png','image/jpeg','image/webp')))
     then raise exception 'Approved delivery artwork could not be verified'; end if;
   kind := case when item.album_id is not null then 'album'
                when item.submission_type in ('album','ep') then item.submission_type else 'single' end;
   -- A failed legacy publication can have left a hidden release and one track.
   -- Reuse only that exact unpublished draft. Never overwrite a public recording.
   insert into public.releases(submission_id,artist_profile_id,slug,title,release_type,release_date,published)
   values (item.id,item.artist_profile_id,'release-'||item.id,item.title,kind,current_date,false)
   on conflict (submission_id) do update set title=excluded.title,release_type=excluded.release_type,
     release_date=excluded.release_date
     where not releases.published and releases.artist_profile_id=excluded.artist_profile_id
   returning id into rid;
   if rid is null or exists(select 1 from public.tracks where release_id=rid and track_number<>1)
     then raise exception 'Existing release requires a manual review'; end if;
   insert into public.tracks(release_id,title,track_number,audio_delivery_path,artwork_delivery_path)
   values (rid,item.title,1,p_audio,p_cover)
   on conflict (release_id,track_number) do update set title=excluded.title,
     audio_delivery_path=excluded.audio_delivery_path,artwork_delivery_path=excluded.artwork_delivery_path,
     duration_seconds=null;
   update public.releases set published=true,published_at=now() where id=rid and not published;
   if not found then raise exception 'Could not publish release'; end if;
 end if;

 update public.music_submissions set status=case when p_decision='publish' then 'published' else p_decision end,
   review_notes=nullif(btrim(p_note),''), reviewed_at=now(), reviewed_by=actor, updated_at=clock_timestamp()
 where id=item.id;
 if not found then raise exception 'Decision could not be recorded'; end if;
 return p_decision;
end;
$$;
revoke all on function public.rp_decide_music(uuid,timestamptz,text,text,text,text) from public,anon;
grant execute on function public.rp_decide_music(uuid,timestamptz,text,text,text,text) to authenticated;

-- Tracks are separately moderated. Only published album members appear.
grant select(album_id,album_title,track_number) on public.music_submissions to anon;
create or replace view public.rp_public_music_catalogue with (security_barrier=true,security_invoker=true) as
select t.id as track_id, t.release_id, t.title as track_title,
       coalesce(ms.track_number::integer,t.track_number) as track_number,
       t.audio_delivery_path,t.artwork_delivery_path,t.duration_seconds,t.explicit_content,r.slug as release_slug,
       coalesce(ms.album_title,r.title) as release_title,r.release_type,r.release_date,r.published_at,
       ap.artist_name,ms.genre,ms.description,ms.album_id
from public.tracks t
join public.releases r on r.id=t.release_id
join public.artist_profiles ap on ap.id=r.artist_profile_id
left join public.music_submissions ms on ms.id=r.submission_id
where r.published=true and t.audio_delivery_path is not null;
revoke all on public.rp_public_music_catalogue from public;
grant select on public.rp_public_music_catalogue to anon,authenticated;
