-- Reuse existing private inquiries. Deploy alongside the account-backed routes.
alter table public.collaboration_inquiries
 drop constraint collaboration_inquiries_inquiry_type_check,
 drop constraint collaboration_inquiries_status_check,
 add constraint collaboration_kind check(inquiry_type in ('artist','producer','label','brand','organization','technology','media','creator','other')),
 add constraint collaboration_status check(status in ('new','reviewing','awaiting_reply','in_discussion','accepted','declined','closed','withdrawn')),
 add column display_name text,
 add column bio text,
 add column social_url text check(char_length(social_url)<=320),
 add column source text check(source ~ '^[a-zA-Z0-9_-]{1,60}$'),
 add column campaign text check(campaign ~ '^[a-zA-Z0-9_-]{1,60}$'),
 add column list_publicly boolean not null default false,
 add column marketing_opt_in boolean not null default false,
 add column listed boolean not null default false,
 add column reply text check(char_length(reply)<=1200),
 add constraint collaboration_profile check(not list_publicly or
    (display_name is not null and char_length(trim(display_name)) between 2 and 80
     and bio is not null and char_length(trim(bio)) between 15 and 600)),
 add constraint collaboration_visible check(not listed or (list_publicly and status='accepted')),
 add constraint collaboration_withdrawn check(status<>'withdrawn' or (not marketing_opt_in and not list_publicly));

create unique index rp_collaboration_one_profile on public.collaboration_inquiries(user_id) where listed;
create index rp_collaboration_browse on public.collaboration_inquiries(display_name,id) where listed;
create table public.rp_collaboration_events (
 id uuid primary key default gen_random_uuid(),
 inquiry uuid not null references public.collaboration_inquiries(id) on delete cascade,
 actor uuid references auth.users(id) on delete set null,
 action text not null,
 status text not null,
 list_publicly boolean not null,
 marketing_opt_in boolean not null,
 listed boolean not null,
 happened_at timestamptz not null default now()
);
create index rp_collaboration_history on public.rp_collaboration_events(inquiry,happened_at desc);
alter table public.rp_collaboration_events enable row level security;
-- Replace legacy client grants. Staff notes and review decisions stay behind the server.
drop policy if exists collaboration_inquiries_owner_create on public.collaboration_inquiries;
drop policy if exists collaboration_inquiries_owner_read on public.collaboration_inquiries;
drop policy if exists collaboration_inquiries_staff_update on public.collaboration_inquiries;
revoke all on public.collaboration_inquiries,public.rp_collaboration_events from public,anon,authenticated;
revoke update(status,staff_notes,assigned_to,reviewed_at,reviewed_by,updated_at) on public.collaboration_inquiries from public,anon,authenticated;
grant select,insert,update on public.collaboration_inquiries to service_role;
grant select,insert on public.rp_collaboration_events to service_role;

-- No contact fields, proposal body, staff metadata or marketing choices cross this boundary.
create function public.rp_collaboration_directory(p_id uuid,p_search text,p_offset int)
 returns table(id uuid,display_name text,category text,bio text,social_url text)
 language sql stable security invoker set search_path='' as $$
 select c.id,c.display_name,c.inquiry_type,c.bio,c.social_url from public.collaboration_inquiries c
 where c.listed and c.list_publicly and c.status='accepted' and (p_id is null or c.id=p_id)
   and (coalesce(p_search,'')='' or strpos(lower(c.display_name||' '||c.inquiry_type||' '||c.bio),lower(p_search))>0)
 order by c.display_name,c.id limit 25 offset greatest(0,p_offset);
$$;

-- Serialize concurrent first submissions. Commit permissions and their audit entry together.
create function public.rp_collaboration_change(p_actor uuid,p_action text,p_data jsonb)
 returns text language plpgsql security invoker set search_path='' as $$
declare
  row_ public.collaboration_inquiries%rowtype;
  key_ uuid:=(p_data->>'id')::uuid;
  want_listing boolean:=coalesce((p_data->>'listed')::boolean,false);
begin
 if p_actor is null or key_ is null or p_action is null then return 'invalid'; end if;
 if p_action='submit' then
   perform pg_advisory_xact_lock(hashtextextended('collab:'||p_actor::text,0));
   select * into row_ from public.collaboration_inquiries where id=key_;
   if found then
     if row_.user_id=p_actor and to_jsonb(row_) @> p_data then return 'exists'; end if;
     return 'conflict';
   end if;
   if (select count(*) from public.collaboration_inquiries where user_id=p_actor and created_at>now()-interval '1 hour')>=5
      or (select count(*) from public.collaboration_inquiries where user_id=p_actor and status in ('new','reviewing','awaiting_reply','in_discussion'))>=20 then return 'limit'; end if;
   insert into public.collaboration_inquiries(id,user_id,contact_name,email,organization,inquiry_type,subject,message,display_name,bio,
      social_url,list_publicly,marketing_opt_in,source,campaign)
   values(key_,p_actor,p_data->>'contact_name',p_data->>'email',p_data->>'organization',p_data->>'inquiry_type',p_data->>'subject',
      p_data->>'message',p_data->>'display_name',p_data->>'bio',p_data->>'social_url',(p_data->>'list_publicly')::boolean,
      (p_data->>'marketing_opt_in')::boolean,p_data->>'source',p_data->>'campaign') returning * into row_;
 else
   select * into row_ from public.collaboration_inquiries where id=key_ for update;
   if not found then return 'unavailable'; end if;
   if p_action='review' then
     if p_actor=row_.user_id or not exists(select 1 from public.user_roles where user_id=p_actor and role in ('administrator','platform_owner','moderator','editor'))
       then return 'forbidden'; end if;
   elsif p_actor<>row_.user_id or p_action not in ('withdraw','unlist','revoke_marketing') then return 'unavailable';
   end if;
   if row_.updated_at is distinct from (p_data->>'updated_at')::timestamptz or row_.status='withdrawn' then return 'stale'; end if;
   if p_action='review' then
     if (p_data->>'status')='withdrawn' or (want_listing and (not row_.list_publicly or (p_data->>'status')<>'accepted')) then return 'consent'; end if;
     update public.collaboration_inquiries set status=p_data->>'status',staff_notes=p_data->>'staff_notes',reply=p_data->>'reply',
      listed=want_listing,reviewed_by=p_actor,reviewed_at=clock_timestamp(),updated_at=clock_timestamp()
      where id=key_ returning * into row_;
   else
     update public.collaboration_inquiries set
      status=case when p_action='withdraw' then 'withdrawn' else status end,
      marketing_opt_in=false,
      list_publicly=case when p_action='revoke_marketing' then list_publicly else false end,
      listed=case when p_action='revoke_marketing' then listed else false end,
      updated_at=clock_timestamp()
      where id=key_ returning * into row_;
   end if;
 end if;
 insert into public.rp_collaboration_events(inquiry,actor,action,status,list_publicly,marketing_opt_in,listed)
   values(key_,p_actor,p_action,row_.status,row_.list_publicly,row_.marketing_opt_in,row_.listed);
 return 'ok';
exception when unique_violation then return 'conflict';
end $$;
revoke all on function public.rp_collaboration_directory(uuid,text,integer),public.rp_collaboration_change(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rp_collaboration_directory(uuid,text,integer),public.rp_collaboration_change(uuid,text,jsonb) to service_role;
