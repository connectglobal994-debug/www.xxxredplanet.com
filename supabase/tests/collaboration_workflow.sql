-- Apply all four collaboration migrations to a development database first.
-- Synthetic metadata only. This test never calls a provider or commits a row.
begin;
do $fixture$
declare collaborator uuid:=gen_random_uuid(); artist uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid();
 channel uuid:=gen_random_uuid(); song uuid:=gen_random_uuid(); oid_ uuid:=gen_random_uuid(); path_ text:=artist||'/'||song||'/audio.mp3';
begin
 insert into auth.users(id) values(artist),(collaborator),(reviewer);
 insert into public.user_roles(user_id,role) values(artist,'artist'),(reviewer,'administrator'),(collaborator,'member');
 insert into public.social_channels(id,owner_user_id,account_label,status,platform,connected_at,provider_account_id)
 values(channel,reviewer,'Synthetic offline channel','connected','instagram',now(),'fixture-'||channel);
 insert into public.rp_studio_orders(id,user_id,pack,cents,manifest) values(oid_,artist,'single',500,jsonb_build_object(
 'artist','Temporary artist','rights',true,'albums',jsonb_build_array(jsonb_build_object('title','Preview',
 'tracks',jsonb_build_array(jsonb_build_object('id',song,'title','Synthetic track','path',path_))))));
 insert into public.rp_studio_media(path,order_id,object_id) values(path_,oid_,gen_random_uuid());
 perform set_config('rp.actor',collaborator::text,true);
 perform set_config('rp.artist',artist::text,true);
 perform set_config('rp.staff',reviewer::text,true);
 perform set_config('rp.channel',channel::text,true);
 perform set_config('rp.track',song::text,true);
 perform set_config('rp.order',oid_::text,true);
end $fixture$;
set local role service_role;
do $check$
declare a uuid:=current_setting('rp.actor')::uuid; b uuid:=current_setting('rp.artist')::uuid; r uuid:=current_setting('rp.staff')::uuid;
 k uuid:=gen_random_uuid(); p jsonb; d jsonb; m uuid:=gen_random_uuid(); ch uuid:=current_setting('rp.channel')::uuid;
 o uuid:=current_setting('rp.order')::uuid; t uuid:=current_setting('rp.track')::uuid; credit uuid; res jsonb;
begin
 if has_any_column_privilege('authenticated','public.collaboration_inquiries','select,insert,update') or
    has_function_privilege('anon','public.rp_collaboration_change(uuid,text,jsonb)','execute') then raise exception 'browser grant'; end if;
 p:=jsonb_build_object('id',k,'contact_name','Private name','email','test@example.invalid','inquiry_type','producer',
   'display_name','Synthetic creator','bio','Synthetic collaborator fixture.','subject','Private proposal',
   'message','Temporary private project proposal and budget.', 'list_publicly',true,'marketing_opt_in',true);
 if public.rp_collaboration_change(a,'submit',p)<>'ok' then raise exception 'submit'; end if;
 if public.rp_collaboration_change(a,'submit',p)<>'exists' then raise exception 'duplicate'; end if;
 if exists(select 1 from public.rp_collaboration_directory(k,'',0)) then raise exception 'unapproved listing'; end if;
 if has_function_privilege('authenticated','public.rp_collaboration_answer(uuid,jsonb)','execute') then raise exception 'browser reply'; end if;
 select jsonb_build_object('id',k,'updated_at',updated_at,'status','awaiting_reply','listed',false,'reply','When?','staff_notes','Internal') into d from public.collaboration_inquiries where id=k;
 if public.rp_collaboration_change(r,'review',d)<>'ok' then raise exception 'ask'; end if;
 select jsonb_build_object('id',k,'updated_at',updated_at,'answer','Next week') into d from public.collaboration_inquiries where id=k;
 if public.rp_collaboration_answer(b,d)<>'unavailable' then raise exception 'foreign answer'; end if;
 if public.rp_collaboration_answer(a,d)<>'ok' then raise exception 'answer'; end if;
 if public.rp_collaboration_answer(a,d)<>'stale' then raise exception 'duplicate answer'; end if;
 if not exists(select 1 from public.collaboration_inquiries where id=k and status='in_discussion'
   and reply is null and staff_notes='Internal' and discussion->0->>'question'='When?'
   and discussion->0->>'answer'='Next week' and discussion::text not like '%Internal%') then raise exception 'private exchange';end if;
 select jsonb_build_object('id',k,'updated_at',updated_at,'status','accepted','listed',true,'reply','Public reply','staff_notes','Private') into d from public.collaboration_inquiries where id=k;
 if public.rp_collaboration_change(a,'review',d)<>'forbidden' then raise exception 'self'; end if;
 if public.rp_collaboration_change(b,'withdraw',d)<>'unavailable' then raise exception 'foreign'; end if;
 if public.rp_collaboration_change(r,'review',d)<>'ok' then raise exception 'review'; end if;
 if public.rp_collaboration_change(r,'review',d)<>'stale' then raise exception 'stale update'; end if;
 select to_jsonb(z) into res from public.rp_collaboration_directory(k,'creator',0) z;
 if res is null or res ?| array['staff_notes','contact_name','email','message','reply','discussion','marketing_opt_in'] then raise exception 'private fields'; end if;
 credit:=public.rp_music_credit_action(b,'request',null,o,t,k,'Producer');
 if credit is null then raise exception 'request';end if;
 if public.rp_music_credit_action(b,'accept',credit,null,null,null,null) is not null then raise exception 'self accept'; end if;
 if public.rp_music_credit_action(a,'accept',credit,null,null,null,null) is null then raise exception 'confirmation';end if;
 if exists(select 1 from public.rp_public_music_credits(null,k)) then raise exception 'unpublished';end if;
 if public.rp_collaboration_campaign(r,'save',k,m,0,'Private simulated draft',null) is null then raise exception 'draft'; end if;
 if public.rp_collaboration_campaign(r,'queue',k,m,1,null,gen_random_uuid()) is not null then raise exception 'missing channel'; end if;
 if public.rp_collaboration_campaign(r,'queue',k,m,1,null,ch) is null then raise exception 'submit for approval'; end if;
 select jsonb_build_object('id',k,'updated_at',updated_at) into d from public.collaboration_inquiries where id=k;
 if public.rp_collaboration_change(a,'revoke_marketing',d)<>'ok' then raise exception 'opt out'; end if;
 if not exists(select 1 from public.social_publish_jobs where channel_id=ch and status='cancelled') then raise exception 'pending job not cancelled'; end if;
 if not exists(select 1 from public.rp_collaboration_directory(k,'',0)) then raise exception 'opt-out hid listing'; end if;
 if public.rp_collaboration_campaign(r,'save',k,gen_random_uuid(),0,'Draft',null) is not null then raise exception 'missing permission'; end if;
 select jsonb_build_object('id',k,'updated_at',updated_at) into d from public.collaboration_inquiries where id=k;
 if public.rp_collaboration_change(a,'withdraw',d)<>'ok' then raise exception 'withdrawal'; end if;
 if exists(select 1 from public.rp_collaboration_directory(k,'',0)) then raise exception 'withdrawn profile'; end if;
 if not exists(select 1 from public.rp_music_credits where id=credit and status='revoked') then raise exception 'not revoked';end if;
 if (select count(*) from public.rp_collaboration_events where inquiry=k)<>6 then raise exception 'audit'; end if;
end $check$;
rollback;
