-- Development only. No live entitlements, review orders or payment transactions.
create table public.rp_review_test_checkouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  submission_id uuid not null unique references public.music_submissions(id) on delete cascade,
  price_id text not null check (price_id ~ '^price_[A-Za-z0-9_]+$'),
  session_id text unique check (session_id ~ '^cs_test_[A-Za-z0-9_]+$'),
  payment_intent text unique check (payment_intent ~ '^pi_[A-Za-z0-9_]+$'),
  status text not null default 'reserved'
    check (status in ('reserved','pending','expired','test_paid','test_failed','test_refunded','test_disputed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index rp_review_test_user on public.rp_review_test_checkouts(user_id);
create table public.rp_review_test_events (
  event_id text primary key check(event_id ~ '^evt_[A-Za-z0-9_]+$'),
  checkout_id uuid not null references public.rp_review_test_checkouts(id) on delete cascade,
  state text not null, received_at timestamptz not null default now()
);
alter table public.rp_review_test_checkouts enable row level security;
alter table public.rp_review_test_events enable row level security;
revoke all on public.rp_review_test_checkouts, public.rp_review_test_events from public,anon,authenticated;
grant select,insert,update on public.rp_review_test_checkouts to service_role;
grant select,insert on public.rp_review_test_events to service_role;
create function public.rp_review_test_event(p_checkout uuid,p_event text,p_session text,p_intent text,p_state text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare a public.rp_review_test_checkouts%rowtype;
begin
  select * into a from public.rp_review_test_checkouts where id=p_checkout for update;
  if not found or a.session_id is null or a.session_id is distinct from p_session
    or (a.payment_intent is not null and a.payment_intent is distinct from p_intent)
    or (p_state in ('test_paid','test_disputed','test_refunded') and p_intent is null)
    or p_state not in ('pending','expired','test_paid','test_failed','test_refunded','test_disputed')
    then raise exception 'Mismatched sandbox checkout'; end if;
  insert into public.rp_review_test_events(event_id,checkout_id,state) values(p_event,p_checkout,p_state)
    on conflict do nothing;
  if not found then return false; end if;
  update public.rp_review_test_checkouts set
    payment_intent=coalesce(payment_intent,p_intent),updated_at=now(),
    status=case when status in ('test_refunded','test_disputed') then status
                when status='test_paid' and p_state not in ('test_refunded','test_disputed') then status
                when status in ('expired','test_failed') and p_state='pending' then status
                else p_state end
    where id=p_checkout;
  return true;
end; $$;
revoke all on function public.rp_review_test_event(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.rp_review_test_event(uuid,text,text,text,text) to service_role;
