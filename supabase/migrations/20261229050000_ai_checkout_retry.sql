-- A terminal test checkout can be retried. Preserve old Stripe IDs and their
-- signed events, so late events cannot be attributed to the next attempt.
alter table public.rp_stripe_test_checkouts add column if not exists retired_at timestamptz;
create unique index if not exists rp_stripe_test_current_user
  on public.rp_stripe_test_checkouts(user_id) where retired_at is null;
alter table public.rp_stripe_test_checkouts drop constraint if exists rp_stripe_test_checkouts_user_id_key;

create or replace function public.rp_reserve_ai_test(
  p_user uuid, p_plan text, p_price text, p_retire uuid default null
) returns setof public.rp_stripe_test_checkouts
language plpgsql security invoker set search_path='' as $$
declare
  attempt public.rp_stripe_test_checkouts%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('rp_test_checkout:' || p_user::text, 0));
  select * into attempt from public.rp_stripe_test_checkouts
    where user_id=p_user and retired_at is null for update;
  if found then
    if p_retire is distinct from attempt.id then
      return next attempt;
      return;
    end if;
    -- Only the service can specify this ID, after checking Stripe directly.
    if attempt.session_id is null then raise exception 'unlinked checkout'; end if;
    update public.rp_stripe_test_checkouts set retired_at=now() where id=attempt.id;
  end if;
  insert into public.rp_stripe_test_checkouts(user_id,plan_code,price_id)
    values (p_user,p_plan,p_price) returning * into attempt;
  return next attempt;
end;
$$;
revoke all on function public.rp_reserve_ai_test(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.rp_reserve_ai_test(uuid,text,text,uuid) to service_role;
