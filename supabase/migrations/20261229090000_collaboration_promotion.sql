-- Private campaign drafts can exist without a social account. Only an explicit
-- staff action can copy a saved caption into the existing review queue.
create table public.rp_collaboration_promotions (
  id uuid primary key,
  inquiry_id uuid not null references public.collaboration_inquiries(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  caption text,
  revision integer not null default 1 check (revision>0),
  state text not null default 'draft' check (state in ('draft','queued','cancelled')),
  job_id uuid unique references public.social_publish_jobs(id) on delete cascade,
  updated_at timestamptz not null default now(),
  check (
    (state='draft' and job_id is null and caption is not null and length(btrim(caption)) between 1 and 5000)
    or (state='queued' and job_id is not null and caption is null)
    or (state='cancelled' and caption is null)
  )
);
create unique index rp_campaign_active_draft on public.rp_collaboration_promotions(inquiry_id) where state='draft';
create index rp_campaign_inquiry on public.rp_collaboration_promotions(inquiry_id,state);
alter table public.rp_collaboration_promotions enable row level security;
revoke all on public.rp_collaboration_promotions from public,anon,authenticated,service_role;
grant select, insert, update on public.rp_collaboration_promotions to service_role;

create function public.rp_collaboration_campaign(
  p_actor uuid, p_action text, p_inquiry uuid, p_id uuid, p_revision integer,
  p_caption text, p_channel uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  d public.rp_collaboration_promotions%rowtype;
  job uuid;
begin
  if not exists (select 1 from public.user_roles where user_id=p_actor
    and role in ('administrator','platform_owner','marketing_manager','social_manager')) then
    raise exception 'Campaign staff required';
  end if;
  -- Lock consent before locking a draft. A simultaneous withdrawal either wins
  -- first or cancels our work in the same transaction as the withdrawal.
  perform 1 from public.collaboration_inquiries where id=p_inquiry and status='accepted'
    and listed and list_publicly and marketing_opt_in for update;
  if not found then return null; end if;
  if p_action='save' and p_revision=0 and p_channel is null then
    insert into public.rp_collaboration_promotions (id,inquiry_id,created_by,updated_by,caption)
      values(p_id,p_inquiry,p_actor,p_actor,btrim(p_caption)) on conflict do nothing returning * into d;
    if not found then return null; end if;
  else
    select * into d from public.rp_collaboration_promotions
      where id=p_id and inquiry_id=p_inquiry and revision=p_revision and state='draft' for update;
    if not found then return null; end if;
    if p_action='queue' and p_caption is null then
      perform 1 from public.social_channels where id=p_channel and status='connected'
        and connected_at is not null and nullif(btrim(provider_account_id),'') is not null for share;
      if not found then return null; end if;
      insert into public.social_publish_jobs(channel_id,caption,status)
        values(p_channel,d.caption,'awaiting_approval') returning id into job;
    elsif p_action='save' and p_channel is null then
      d.caption:=btrim(p_caption);
    elsif p_action='discard' and p_channel is null and p_caption is null then
      d.caption:=null;
    else
      return null;
    end if;
    update public.rp_collaboration_promotions set
      caption=case when p_action='save' then d.caption end,
      state=case p_action when 'queue' then 'queued' when 'discard' then 'cancelled' else 'draft' end,
      job_id=job,updated_by=p_actor,revision=revision+1,updated_at=now()
      where id=d.id returning * into d;
  end if;
  return jsonb_build_object('id',d.id,'state',d.state,'revision',d.revision);
end $$;
revoke all on function public.rp_collaboration_campaign(uuid,text,uuid,uuid,integer,text,uuid) from public,anon,authenticated;
grant execute on function public.rp_collaboration_campaign(uuid,text,uuid,uuid,integer,text,uuid) to service_role;

-- Re-consent never revives previously cancelled work. Preserve publications
-- that already occurred and leave all unrelated social jobs untouched.
create function public.rp_cancel_collaboration_campaigns()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if new.status='accepted' and new.listed and new.list_publicly and new.marketing_opt_in
      and new.display_name is not distinct from old.display_name then return new; end if;
  end if;
  update public.social_publish_jobs j set status='cancelled',caption='[Campaign cancelled]',
    approved_by=null,scheduled_at=null,last_error=null
    from public.rp_collaboration_promotions d
    where d.inquiry_id=old.id and d.job_id=j.id
      and j.status in ('draft','awaiting_approval','scheduled','failed') and j.published_at is null;
  update public.rp_collaboration_promotions set state='cancelled',caption=null,
    revision=revision+1,updated_at=now(),updated_by=null
    where inquiry_id=old.id and (state='draft' or (state='queued' and exists (
      select 1 from public.social_publish_jobs j where j.id=job_id and j.status='cancelled')));
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.rp_cancel_collaboration_campaigns() from public,anon,authenticated;
grant execute on function public.rp_cancel_collaboration_campaigns() to service_role;
create trigger rp_cancel_collaboration_campaigns before update or delete on public.collaboration_inquiries
  for each row execute function public.rp_cancel_collaboration_campaigns();
