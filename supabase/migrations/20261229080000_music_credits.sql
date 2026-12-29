-- Preview music credits. A draft track becomes the submission with the same
-- UUID when the full order is settled. No email, payout or file grant is stored.
create table public.rp_music_credits (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.rp_studio_orders(id) on delete cascade,
  submission_id uuid not null,
  profile_id uuid not null references public.collaboration_inquiries(id) on delete cascade,
  role text not null check(role in ('Featured artist','Producer','Songwriter','Composer','Vocalist','Musician',
    'Recording engineer','Mixing engineer','Mastering engineer')),
  status text not null default 'pending' check(status in ('pending','accepted','declined','withdrawn','revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(order_id,submission_id,profile_id,role)
);
create index rp_credit_inbox on public.rp_music_credits(profile_id,created_at desc);
create index rp_credit_public on public.rp_music_credits(submission_id) where status='accepted';
alter table public.rp_music_credits enable row level security;
revoke all on public.rp_music_credits from public,anon,authenticated,service_role;
grant select,insert,update(status,updated_at) on public.rp_music_credits to service_role;
grant select(id,artist_name,owner_user_id) on public.artist_profiles to service_role;
grant select(artist_profile_id) on public.music_submissions to service_role;
grant select(artist_profile_id) on public.releases to service_role;

-- Removing a listing revokes consent for every pending and approved appearance.
-- Re-listing cannot silently bring old credits back.
create function public.rp_revoke_unlisted_credits() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.status is distinct from 'accepted' or new.listed is not true or new.list_publicly is not true
    or new.user_id is distinct from old.user_id or new.display_name is distinct from old.display_name then
    update public.rp_music_credits set status='revoked',updated_at=now()
      where profile_id=old.id and status in ('pending','accepted');
  end if;
  return new;
end $$;
revoke all on function public.rp_revoke_unlisted_credits() from public,anon,authenticated;
create trigger rp_revoke_unlisted_credits after update of status,listed,list_publicly,user_id,display_name
  on public.collaboration_inquiries for each row execute function public.rp_revoke_unlisted_credits();

-- Only files reserved by this exact Studio order are eligible. Submitted
-- tracks must still belong to the artist and remain in review or published.
create function public.rp_credit_tracks(p_order uuid)
returns table(id uuid,title text,album text,album_no bigint,track_no bigint)
language sql stable security invoker set search_path='' as $$
  select (t.song->>'id')::uuid,t.song->>'title',a.item->>'title',a.n,t.n
  from public.rp_studio_orders o
  cross join lateral jsonb_array_elements(o.manifest->'albums') with ordinality a(item,n)
  cross join lateral jsonb_array_elements(a.item->'tracks') with ordinality t(song,n)
  join public.rp_studio_media media on media.order_id=o.id and media.path=t.song->>'path'
  where o.id=p_order and not o.advance and o.manifest->>'rights'='true' and (
    o.status in ('draft','checkout','pending') or (o.status='test_paid' and exists (
      select 1 from public.music_submissions s join public.artist_profiles ap on s.artist_profile_id=ap.id
      where s.studio_order_id=o.id and s.id::text=t.song->>'id' and ap.owner_user_id=o.user_id
        and s.rights_declaration and s.status in ('submitted','rights_review','needs_changes','approved','published')
    ))
  );
$$;

create function public.rp_music_credit_action(p_user uuid,p_action text,p_credit uuid,p_order uuid,p_track uuid,p_profile uuid,p_role text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare result uuid; target text;
begin
  if p_user is null then return null; end if;
  if p_action='request' then
    perform pg_advisory_xact_lock(hashtextextended('credit:'||p_user::text,0));
    perform 1 from public.rp_studio_orders o join public.collaboration_inquiries p on p.id=p_profile
      where o.id=p_order and o.user_id=p_user and p.user_id<>p_user and p.list_publicly and p.listed
      and p.status='accepted' and exists(select 1 from public.rp_credit_tracks(o.id) t where t.id=p_track)
      for share of o,p;
    if not found then return null; end if;
    select id into result from public.rp_music_credits where order_id=p_order and submission_id=p_track
      and profile_id=p_profile and role=p_role and status in ('pending','accepted');
    if found then return result; end if;
    -- Bound unsolicited requests. Closed combinations cannot be re-sent.
    if (select count(*) from public.rp_music_credits c join public.rp_studio_orders o on o.id=c.order_id
        where o.user_id=p_user and c.created_at>now()-interval '24 hours')>=60
      or (select count(*) from public.rp_music_credits where order_id=p_order and submission_id=p_track
        and status in ('pending','accepted'))>=12 then return null; end if;
    insert into public.rp_music_credits(order_id,submission_id,profile_id,role)
      values(p_order,p_track,p_profile,p_role) on conflict do nothing returning id into result;
    return result;
  end if;
  target:=case p_action when 'accept' then 'accepted' when 'decline' then 'declined'
    when 'withdraw' then 'withdrawn' when 'revoke' then 'revoked' end;
  if target is null then return null; end if;
  update public.rp_music_credits c set status=target,updated_at=case when c.status=target then c.updated_at else now() end
    from public.rp_studio_orders o,public.collaboration_inquiries p
    where c.id=p_credit and c.order_id=o.id and c.profile_id=p.id and (
      (p_action='withdraw' and o.user_id=p_user and c.status in ('pending','accepted','withdrawn'))
      or (p.user_id=p_user and (
        (p_action='revoke' and c.status in ('accepted','revoked'))
        or (p_action='decline' and c.status in ('pending','declined'))
        or (p_action='accept' and c.status in ('pending','accepted') and p.status='accepted'
          and p.list_publicly and p.listed and exists(
            select 1 from public.rp_credit_tracks(o.id) t where t.id=c.submission_id))
      ))
    ) returning c.id into result;
  return result;
end $$;

-- Only titles, display names and roles are shared. The recipient cannot read
-- the order ID, artist account ID, contact address, files or private notes.
create function public.rp_get_music_credits(p_user uuid,p_order uuid,p_page integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare songs jsonb:='[]'; entries jsonb;
begin
  if p_user is null or p_page is null or p_page not between 0 and 99999 then return null; end if;
  if p_order is not null then
    if not exists(select 1 from public.rp_studio_orders where id=p_order and user_id=p_user and not advance)
      then return null; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'album',album) order by album_no,track_no),'[]')
      into songs from public.rp_credit_tracks(p_order);
  end if;
  select coalesce(jsonb_agg(info order by rank_no,created_at desc,id),'[]') into entries from (
    select c.id,c.created_at,case c.status when 'pending' then 0 when 'accepted' then 1 else 2 end as rank_no,
      jsonb_build_object('id',c.id,'artist',o.manifest->>'artist','title',song.title,'role',c.role,'status',c.status,
        'name',case when p.status='accepted' and p.list_publicly and p.listed then p.display_name else 'Unlisted collaborator' end) as info
    from public.rp_music_credits c
    join public.rp_studio_orders o on o.id=c.order_id
    join public.collaboration_inquiries p on p.id=c.profile_id
    join lateral public.rp_credit_tracks(o.id) song on song.id=c.submission_id
    where (p_order=o.id and p_user=o.user_id) or (p_order is null and p.user_id=p_user and p.listed and p.list_publicly
      and p.status='accepted' and c.status in ('pending','accepted'))
    order by rank_no,c.created_at desc,c.id limit 21 offset p_page*20
  ) page;
  return jsonb_build_object('tracks',songs,'credits',entries-20,'hasMore',jsonb_array_length(entries)>20);
end $$;

-- Recheck both consents, verified payment and publication on every public read.
create function public.rp_public_music_credits(p_tracks uuid[],p_profile uuid)
returns table("trackId" uuid,"profileId" uuid,name text,role text,title text,artist text)
language sql stable security invoker set search_path='' as $$
  select t.id,p.id,p.display_name,c.role,t.title,ap.artist_name
    from public.rp_music_credits c
    join public.collaboration_inquiries p on p.id=c.profile_id and p.status='accepted' and p.list_publicly and p.listed
    join public.rp_studio_orders o on o.id=c.order_id and o.status='test_paid' and not o.advance
    join public.music_submissions s on s.id=c.submission_id and s.studio_order_id=o.id and s.status='published' and s.rights_declaration
    join public.artist_profiles ap on ap.id=s.artist_profile_id and ap.owner_user_id=o.user_id
    join public.releases r on r.submission_id=s.id and r.artist_profile_id=ap.id and r.published
    join public.tracks t on t.release_id=r.id and t.track_number=1 and t.audio_delivery_path like 'releases/%'
    where c.status='accepted' and ((p_tracks is null and p.id=p_profile)
      or (p_profile is null and cardinality(p_tracks) between 1 and 100 and t.id=any(p_tracks)))
    order by c.created_at desc,c.id limit 1000;
$$;
revoke all on function public.rp_credit_tracks(uuid),public.rp_music_credit_action(uuid,text,uuid,uuid,uuid,uuid,text),
  public.rp_get_music_credits(uuid,uuid,integer),public.rp_public_music_credits(uuid[],uuid) from public,anon,authenticated;
grant execute on function public.rp_credit_tracks(uuid),public.rp_music_credit_action(uuid,text,uuid,uuid,uuid,uuid,text),
  public.rp_get_music_credits(uuid,uuid,integer),public.rp_public_music_credits(uuid[],uuid) to service_role;
