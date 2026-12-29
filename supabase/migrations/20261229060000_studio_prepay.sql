-- Preview billing only. A credit is one verified, account-bound purchase.
alter table public.rp_studio_orders
  add column advance boolean not null default false,
  add column redeemed_by uuid unique references public.rp_studio_orders(id),
  add column redeemed_at timestamptz,
  drop constraint rp_studio_orders_manifest_check,
  add constraint rp_order_contents check (
    (advance and manifest='{"albums":[]}'::jsonb)
    or (not advance and jsonb_typeof(manifest)='object' and manifest @> '{"rights":true}'::jsonb)),
  add constraint rp_credit_usage check (
    (redeemed_by is null and redeemed_at is null) or
    (advance and redeemed_by is not null and redeemed_by<>id and redeemed_at is not null
      and status in ('test_paid','refunded','disputed')));
grant update(redeemed_by,redeemed_at) on public.rp_studio_orders to service_role;
create unique index rp_one_open_credit on public.rp_studio_orders(user_id,pack)
 where advance and redeemed_by is null and status in ('draft','checkout','pending','test_paid');

create function public.rp_studio_advance(p_user uuid,p_pack text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare k uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 select id into k from public.rp_studio_orders where user_id=p_user and pack=p_pack
   and advance and redeemed_by is null and status in ('draft','checkout','pending','test_paid') for update;
 if found then return k; end if;
 insert into public.rp_studio_orders(id,user_id,pack,cents,manifest,advance)
 values(gen_random_uuid(),p_user,p_pack,case p_pack when 'single' then 500 when 'album' then 1000 when 'double' then 2000 end,
   '{"albums":[]}',true) returning id into k;
 return k;
end $$;
revoke all on function public.rp_studio_advance(uuid,text) from public,anon,authenticated;
grant execute on function public.rp_studio_advance(uuid,text) to service_role;

create or replace function public.rp_finish_studio(p_order uuid,p_user uuid,p_state text,p_event text,p_session text,p_intent text)
 returns boolean language plpgsql security invoker set search_path='' as $$
declare
 o public.rp_studio_orders%rowtype; a jsonb; t jsonb; m jsonb; profile uuid; n integer; grouped boolean;
begin
 select * into strict o from public.rp_studio_orders where id=p_order and user_id=p_user for update;
 if p_state='redeem' then
   if o.advance or o.status<>'draft' or o.session_id is not null or p_session is not null or p_intent is not null
      then return false; end if;
   -- The update takes the credit lock. A competing redemption cannot spend it again.
   update public.rp_studio_orders set redeemed_by=o.id,redeemed_at=now()
     where id=substring(p_event from 8)::uuid and p_event='credit_'||id::text
       and advance and user_id=o.user_id and pack=o.pack and cents=o.cents
       and status='test_paid' and session_id is not null and intent_id is not null and redeemed_by is null;
   if not found then return false; end if;
   p_state:='test_paid';
 elsif p_state not in ('test_paid','pending','expired','failed','refunded','disputed') or p_event !~ '^evt_[a-zA-Z0-9_]+$'
   or o.session_id is null or o.session_id is distinct from p_session
   or (o.intent_id is not null and o.intent_id is distinct from p_intent)
   or (p_state in ('test_paid','refunded','disputed') and p_intent is null)
   then raise exception 'Invalid test settlement'; end if;
 insert into public.rp_studio_events values(p_event,o.id,p_state,now()) on conflict do nothing;
 if not found then
   if p_event like 'credit%' then raise exception 'Inconsistent redemption'; end if;
   return false;
 end if;
 if o.status in ('refunded','disputed','rehearsal') or (o.status='test_paid' and p_state not in ('refunded','disputed')) then return false; end if;
 update public.rp_studio_orders set status=p_state,intent_id=coalesce(intent_id,p_intent) where id=o.id;
 if o.advance then
   if p_state in ('refunded','disputed') and o.redeemed_by is not null then
     update public.rp_studio_orders set status=p_state where id=o.redeemed_by and user_id=o.user_id and not advance;
   end if;
   return true;
 end if;
 if p_state<>'test_paid' then return true; end if;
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
