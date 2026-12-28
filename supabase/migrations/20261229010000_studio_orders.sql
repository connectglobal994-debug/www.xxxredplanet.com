-- Development. No live checkout, no automatic publication or financial credit.
create table public.rp_studio_orders(
 id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade,
 pack text not null check(pack in ('single','album','double')),
 cents integer not null check(cents=case pack when 'single' then 500 when 'album' then 1000 else 2000 end),
 manifest jsonb not null check(jsonb_typeof(manifest)='object' and manifest->>'rights'='true'),
 status text not null default 'draft' check(status in ('draft','checkout','pending','expired','failed','test_paid','refunded','disputed','rehearsal')),
 session_id text unique check(session_id ~ '^cs_test_[a-zA-Z0-9_]+$'),
 intent_id text unique check(intent_id ~ '^pi_[a-zA-Z0-9_]+$'),
 checkout_started_at timestamptz,
 created_at timestamptz not null default now()
);
create index rp_studio_user_orders on public.rp_studio_orders(user_id,created_at desc);
create table public.rp_studio_media(
 path text primary key, order_id uuid not null references public.rp_studio_orders(id) on delete cascade,
 object_id uuid not null unique
);
create index rp_studio_media_order on public.rp_studio_media(order_id);
create table public.rp_studio_events(
 event_id text primary key, order_id uuid not null references public.rp_studio_orders(id) on delete cascade,
 state text not null, received_at timestamptz not null default now()
);
alter table public.music_submissions
 add column studio_order_id uuid references public.rp_studio_orders(id) on delete cascade,
 add column album_id uuid, add column album_title text, add column track_number smallint,
 add constraint rp_studio_album_shape check(
 (album_id is null and track_number is null and album_title is null) or
 (album_id is not null and studio_order_id is not null and album_title is not null and
 track_number is not null and track_number between 1 and 10 and char_length(album_title) between 1 and 160));
create unique index rp_studio_album_sequence on public.music_submissions(album_id,track_number) where album_id is not null;
create index rp_studio_order_tracks on public.music_submissions(studio_order_id) where studio_order_id is not null;

-- Playback samples are advisory. Dedupe signed-in listeners per track per UTC day.
create table public.rp_studio_plays(
 track_id uuid not null references public.tracks(id) on delete cascade,
 listener uuid not null references auth.users(id) on delete cascade,
 play_day date not null default (now() at time zone 'utc')::date,
 primary key(track_id,play_day,listener)
);
-- Future purchase entitlements are separate from submission fees. No issuer here.
create table public.rp_album_access(
 album_id uuid not null, buyer uuid not null references auth.users(id) on delete cascade,
 receipt_ref text unique not null, granted_at timestamptz not null default now(), revoked_at timestamptz,
 primary key(album_id,buyer)
);
alter table public.rp_studio_orders enable row level security;
alter table public.rp_studio_events enable row level security;
alter table public.rp_studio_media enable row level security;
alter table public.rp_studio_plays enable row level security;
alter table public.rp_album_access enable row level security;
revoke all on public.rp_studio_orders,public.rp_studio_media,public.rp_studio_events,public.rp_studio_plays,public.rp_album_access from public,anon,authenticated,service_role;
grant select,insert,delete,update(status,session_id,intent_id,checkout_started_at) on public.rp_studio_orders to service_role;
grant select,insert on public.rp_studio_media,public.rp_studio_events,public.rp_studio_plays to service_role;
grant select on public.rp_album_access to service_role;

create schema if not exists rp_studio_internal;
revoke all on schema rp_studio_internal from public,anon,authenticated;
create function rp_studio_internal.removable(p_path text) returns boolean
 language sql stable security definer set search_path='' as $$
 select not exists(select 1 from public.rp_studio_media where path=p_path)
 and not exists(select 1 from public.music_submissions
   where audio_object_path=p_path or artwork_object_path=p_path);
$$;
revoke all on function rp_studio_internal.removable(text) from public,anon;
grant usage on schema rp_studio_internal to authenticated;
grant execute on function rp_studio_internal.removable(text) to authenticated;
create policy rp_studio_protect_saved on storage.objects as restrictive for delete to authenticated
 using (bucket_id<>'rp-music-private' or rp_studio_internal.removable(name));
create index if not exists rp_audio_master_lookup on public.music_submissions(audio_object_path);
create index if not exists rp_cover_lookup on public.music_submissions(artwork_object_path);

-- Direct client writes cannot manufacture album fields or route an unpaid draft into review.
create function rp_studio_internal.protect_order() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' and new.studio_order_id is not null then
   if new.status<>'submitted' or not exists(select 1 from public.rp_studio_orders o
      join public.artist_profiles a on a.owner_user_id=o.user_id
      where o.id=new.studio_order_id and o.status in ('test_paid','rehearsal') and a.id=new.artist_profile_id)
   then raise exception 'Order required'; end if;
 elsif tg_op='UPDATE' then
   if (new.studio_order_id,new.album_id,new.album_title,new.track_number)
       is distinct from (old.studio_order_id,old.album_id,old.album_title,old.track_number)
      or (old.status='draft' and new.status='submitted') then raise exception 'Use the studio submission process'; end if;
   if old.studio_order_id is not null and (
      (new.id,new.artist_profile_id,new.audio_object_path,new.artwork_object_path)
       is distinct from (old.id,old.artist_profile_id,old.audio_object_path,old.artwork_object_path)
      or (new.status in ('approved','published','submitted') and not exists(
          select 1 from public.rp_studio_orders where id=old.studio_order_id and status in ('test_paid','rehearsal'))))
      then raise exception 'Invalid release change'; end if;
 end if;
 return new;
end; $$;
revoke all on function rp_studio_internal.protect_order() from public,anon,authenticated;
create trigger rp_protect_studio before insert or update on public.music_submissions for each row execute function rp_studio_internal.protect_order();

-- Server checks exact paths, formats and the artist session. Recheck ownership and lock
-- all referenced media together. Lost responses can be retried with the same manifest.
create function public.rp_stage_studio(p_user uuid,p_manifest jsonb) returns uuid
 language plpgsql security invoker set search_path='' as $$
declare
 oid_ uuid:=(p_manifest->>'id')::uuid; a jsonb; t jsonb; path_ text; media_id uuid;
 kind text:=p_manifest->>'pack'; n integer;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 if exists(select 1 from public.rp_studio_orders where id=oid_ and user_id=p_user and manifest=p_manifest) then return oid_; end if;
 if jsonb_array_length(p_manifest->'albums') is distinct from (case when kind='double' then 2 else 1 end)
   or p_manifest->>'rights' is distinct from 'true'
   or (select count(*) from public.rp_studio_orders where user_id=p_user and status='draft')>=20
   then raise exception 'Invalid studio draft or too many open drafts'; end if;
 insert into public.rp_studio_orders(id,user_id,pack,cents,manifest)
 values(oid_,p_user,kind,(p_manifest->>'cents')::int,p_manifest);
 for a in select * from jsonb_array_elements(p_manifest->'albums') loop
   n:=jsonb_array_length(a->'tracks');
   if n is null or n not between 1 and 10 or (kind='single' and n<>1) then raise exception 'Invalid track count'; end if;
   for t in select * from jsonb_array_elements(a->'tracks') loop
     path_:=t->>'path';
     select id into strict media_id from storage.objects where bucket_id='rp-music-private' and name=path_
       and owner_id=p_user::text and split_part(name,'/',1)=p_user::text and split_part(name,'/',2)=t->>'id'
       and (metadata->>'size')::bigint between 1 and 52428800 and metadata->>'mimetype'=case split_part(name,'.',2)
          when 'mp3' then 'audio/mpeg' when 'wav' then 'audio/wav' when 'm4a' then 'audio/mp4'
          when 'mp4' then 'audio/mp4' when 'aac' then 'audio/aac' when 'ogg' then 'audio/ogg'
          when 'flac' then 'audio/flac' when 'webm' then 'audio/webm' end;
     insert into public.rp_studio_media values(path_,oid_,media_id);
   end loop;
   path_:=a->>'art';
   if path_ is not null then
     select id into strict media_id from storage.objects where bucket_id='rp-music-private' and name=path_
       and owner_id=p_user::text and split_part(name,'/',1)=p_user::text
       and (metadata->>'size')::bigint between 1 and 8388608 and metadata->>'mimetype'=case split_part(name,'.',2) when 'jpg' then 'image/jpeg' when 'jpeg' then 'image/jpeg'
         when 'webp' then 'image/webp' when 'png' then 'image/png' end;
     insert into public.rp_studio_media values(path_,oid_,media_id);
   end if;
 end loop;
 return oid_;
end; $$;

-- Only verified server events can put a complete order on the review desk.
create function public.rp_finish_studio(p_order uuid,p_user uuid,p_state text,p_event text,p_session text,p_intent text)
 returns boolean language plpgsql security invoker set search_path='' as $$
declare
 o public.rp_studio_orders%rowtype; a jsonb; t jsonb; m jsonb; profile uuid; n integer; grouped boolean;
begin
 select * into strict o from public.rp_studio_orders where id=p_order and user_id=p_user for update;
 if p_state='rehearsal' then
   if o.status<>'draft' or o.session_id is not null or p_session is not null or p_intent is not null
     or p_event is distinct from 'preview_'||o.id::text then raise exception 'Not an unpaid rehearsal'; end if;
 elsif p_state not in ('test_paid','pending','expired','failed','refunded','disputed') or p_event !~ '^evt_[a-zA-Z0-9_]+$'
   or o.session_id is null or o.session_id is distinct from p_session
   or (o.intent_id is not null and o.intent_id is distinct from p_intent)
   or (p_state in ('test_paid','refunded','disputed') and p_intent is null)
   then raise exception 'Invalid test settlement'; end if;
 insert into public.rp_studio_events values(p_event,o.id,p_state,now()) on conflict do nothing;
 if not found then return false; end if;
 if o.status in ('refunded','disputed','rehearsal') or (o.status='test_paid' and p_state not in ('refunded','disputed')) then return false; end if;
 update public.rp_studio_orders set status=p_state,intent_id=coalesce(intent_id,p_intent) where id=o.id;
 if p_state not in ('test_paid','rehearsal') then return true; end if;
 if exists(select 1 from public.rp_studio_media x where x.order_id=o.id and not exists(
   select 1 from storage.objects s where s.bucket_id='rp-music-private' and s.name=x.path and s.id=x.object_id and s.owner_id=o.user_id::text))
   then raise exception 'Missing master'; end if;
 m:=o.manifest;
 insert into public.artist_profiles(owner_user_id,artist_name) values(o.user_id,m->>'artist') on conflict(owner_user_id) do nothing;
 select id into strict profile from public.artist_profiles where owner_user_id=o.user_id;
 grouped:=o.pack<>'single';
 for a in select * from jsonb_array_elements(m->'albums') loop
   n:=0;
   for t in select * from jsonb_array_elements(a->'tracks') loop
     n:=n+1;
     insert into public.music_submissions(id,studio_order_id,artist_profile_id,title,submission_type,status,submitted_at,
       album_id,album_title,track_number,audio_object_path,artwork_object_path,rights_declaration,
       ai_assistance_disclosed,sample_disclosure,description,genre,release_date,contributor_credits)
     values((t->>'id')::uuid,o.id,profile,t->>'title',case when grouped then 'album' else 'single' end,'submitted',now(),
       case when grouped then (a->>'id')::uuid end,case when grouped then a->>'title' end,case when grouped then n end,
       t->>'path',a->>'art',true,(m->>'ai')::boolean,m->>'disclosure',m->>'notes',m->>'genre',nullif(m->>'date','')::date,'[]'::jsonb);
   end loop;
 end loop;
 return true;
end; $$;
revoke all on function public.rp_stage_studio(uuid,jsonb),public.rp_finish_studio(uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.rp_stage_studio(uuid,jsonb),public.rp_finish_studio(uuid,uuid,text,text,text,text) to service_role;
