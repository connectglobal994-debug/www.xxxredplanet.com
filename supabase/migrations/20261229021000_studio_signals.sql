-- Advisory listener signals. The web server resolves the listener from Supabase Auth.
-- Never use client playback reports as proof of royalties or money due.
grant select(id,release_id,title,track_number,audio_delivery_path) on public.tracks to service_role;
grant select(id,submission_id,published) on public.releases to service_role;
grant select(id,status,album_id,track_number,studio_order_id,rights_declaration) on public.music_submissions to service_role;

create function public.rp_music_play(p_listener uuid,p_track uuid) returns void
 language sql security invoker set search_path='' as $$
 insert into public.rp_studio_plays(track_id,listener)
 select t.id,p_listener from public.tracks t join public.releases r on r.id=t.release_id
 where t.id=p_track and r.published and t.audio_delivery_path is not null
 on conflict(track_id,play_day,listener) do nothing;
$$;

-- Disabled by design. No live order, receipt or entitlement issuer exists in
-- the test schema. Live availability requires a separately reviewed migration.
-- Match every expected song to the same album, verified artist opt-in and
-- published delivery recording. Never return a private master or partial order.
create function public.rp_album_delivery(p_buyer uuid,p_album uuid)
 returns table(position_no integer,title text,delivery_path text,expected integer)
 language sql stable security invoker set search_path='' as $$
 with eligible as (
   select o.id as order_id,a.album->'tracks' as songs
   from public.rp_album_access ac
   join public.music_submissions s on s.album_id=ac.album_id and s.track_number=1
   join public.rp_studio_orders o on o.id=s.studio_order_id
   cross join lateral jsonb_array_elements(o.manifest->'albums') as a(album)
   where ac.buyer=p_buyer and ac.album_id=p_album and ac.revoked_at is null
     and ac.granted_at<=now() and ac.receipt_ref ~ '^cs_live_[a-zA-Z0-9]+$'
     and o.status='paid' and o.session_id ~ '^cs_live_[a-zA-Z0-9]+$' and o.intent_id is not null
     and ac.receipt_ref<>o.session_id and o.pack in ('album','double')
     and o.manifest->'downloads'='true'::jsonb and a.album->>'id'=p_album::text
 ), deliveries as (
   select song.ordinality::int as pos,t.title as song_title,t.audio_delivery_path as path,
     jsonb_array_length(e.songs) as required
   from eligible e
   cross join lateral jsonb_array_elements(e.songs) with ordinality as song(info,ordinality)
   join public.music_submissions s on s.album_id=p_album and s.studio_order_id=e.order_id
     and s.track_number=song.ordinality and s.id::text=song.info->>'id'
   join public.releases r on r.submission_id=s.id and r.published
   join public.tracks t on t.release_id=r.id and t.track_number=1
   where s.status='published' and s.rights_declaration and t.audio_delivery_path like 'releases/%'
 )
 select d.pos,d.song_title,d.path,d.required from deliveries d
 where d.required between 1 and 10 and d.required=(select count(*) from deliveries)
   and d.required=(select count(*) from public.music_submissions ms where ms.album_id=p_album)
 order by d.pos;
$$;
revoke all on function public.rp_music_play(uuid,uuid),public.rp_album_delivery(uuid,uuid) from public,anon,authenticated;
grant execute on function public.rp_music_play(uuid,uuid),public.rp_album_delivery(uuid,uuid) to service_role;
