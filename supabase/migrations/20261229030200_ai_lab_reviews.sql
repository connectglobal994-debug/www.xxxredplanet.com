-- Private human evaluations. No direct browser grant and no model updates.
create table public.rp_ai_lab_entries (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  task_key text not null check (task_key in ('music-v1','support-v1','data-v1','studio-v1')),
  attempt smallint not null check (attempt between 1 and 3),
  accuracy smallint not null check (accuracy between 1 and 5),
  relevance smallint not null check (relevance between 1 and 5),
  care smallint not null check (care between 1 and 5),
  critique text not null check (char_length(btrim(critique)) between 30 and 1000),
  correction text not null check (char_length(btrim(correction)) between 30 and 1600 and correction <> critique),
  consent_version text not null check (consent_version = 'lab-v1'),
  share_allowed boolean not null,
  created_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','revise','accepted')),
  reviewer_id uuid check (reviewer_id <> author_id),
  reviewed_at timestamptz,
  rating smallint check (rating between 1 and 5),
  feedback text check (char_length(btrim(feedback)) between 20 and 800),
  make_draft boolean not null default false,
  knowledge_id uuid,
  unique(author_id,task_key,attempt),
  check (status <> 'accepted' or rating >= 4),
  check ((status = 'pending' and reviewer_id is null and reviewed_at is null and rating is null and feedback is null)
      or (status <> 'pending' and reviewer_id is not null and reviewed_at is not null and rating is not null and feedback is not null)),
  check ((not make_draft and knowledge_id is null)
      or (make_draft and share_allowed and status='accepted' and knowledge_id is not null))
);
create index rp_ai_lab_pending on public.rp_ai_lab_entries(created_at,id) where status='pending';
alter table public.rp_ai_lab_entries enable row level security;
revoke all on public.rp_ai_lab_entries from public, anon, authenticated, service_role;
grant select, insert(author_id, task_key, attempt, accuracy, relevance, care, critique, correction, consent_version, share_allowed),
  update(status,reviewer_id,rating,feedback,make_draft) on public.rp_ai_lab_entries to service_role;

-- Column-level grants freeze the original submission and consent. Reviews are single-use.
create function public.rp_ai_lab_transition()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  topic text;
begin
  if tg_op='INSERT' then
    if new.status<>'pending' or (new.attempt>1 and not exists (
      select 1 from public.rp_ai_lab_entries e where e.author_id=new.author_id and e.task_key=new.task_key
        and e.attempt=new.attempt-1 and e.status='revise'
    )) then
      raise exception 'Invalid assignment attempt';
    end if;
    return new;
  end if;
  if old.status<>'pending' or new.status not in ('accepted','revise')
     or new.reviewer_id=old.author_id or not exists (
       select 1 from public.user_roles r where r.user_id=new.reviewer_id and r.role in ('administrator','platform_owner')
     ) then
    raise exception 'Review unavailable';
  end if;
  new.reviewed_at:=now();
  if new.make_draft then
    if not old.share_allowed or new.status<>'accepted' or new.rating<4 then
      raise exception 'Draft requires permission and approval';
    end if;
    topic:=case old.task_key
      when 'music-v1' then 'Preparing an album for distribution'
      when 'support-v1' then 'Helping someone recover account access'
      when 'data-v1' then 'Comparing music completion rates'
      when 'studio-v1' then 'Giving useful studio feedback'
    end;
    -- Only the opt-in correction can enter the draft library. No identity or private notes.
    insert into public.rp_ai_knowledge(title,body,category,source_name,rights_basis,status)
    values ('Practice example • '||topic,old.correction,'AI Lab','Red Planet AI Lab',
      'Contributor opted into public use and external AI retrieval under lab-v1. Check rights and accuracy before publishing.','draft')
    returning id into new.knowledge_id;
  end if;
  return new;
end;
$$;
revoke all on function public.rp_ai_lab_transition() from public, anon, authenticated;
create trigger rp_ai_lab_transition_guard before insert or update on public.rp_ai_lab_entries
  for each row execute function public.rp_ai_lab_transition();
