-- One workspace per user already exists. These numbered slots are local research
-- accounts only. A slot has no broker identity, login fields or execution switch.
create table public.rp_bot_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.trading_workspaces(id) on delete cascade,
  slot smallint not null check (slot between 1 and 5),
  created_at timestamptz not null default now(),
  demo_link_requested boolean not null default false,
  observer_nonce uuid,
  observer_seq bigint not null default -1 check (observer_seq between -1 and 9007199254740991),
  observer_stage text check (observer_stage ~ '^5[.]([1-9]|1[0-9]|2[01])$'),
  observer_integrity text check (observer_integrity in ('MISSING','UNVERIFIED','INVALID','INCOMPLETE','VERIFIED')),
  observer_at timestamptz,
  report_seq bigint not null default -1 check (report_seq between -1 and 9007199254740991),
  report jsonb,
  unique(workspace_id, slot),
  check ((observer_at is null and observer_seq = -1 and observer_integrity is null and observer_stage is null)
      or (observer_nonce is not null and observer_at is not null and observer_seq >= 0
          and observer_integrity is not null and (observer_stage is null) = (observer_integrity='MISSING'))),
  check ((report is null and report_seq = -1) or
    (report is not null and report_seq >= 0 and jsonb_typeof(report)='object' and pg_column_size(report)<8192
      and (report->>'account_id') is not distinct from id::text
      and (report#>>'{telemetry,workspace_id}') is not distinct from workspace_id::text
      and (report#>>'{telemetry,sequence}') is not distinct from report_seq::text
      and (report#>'{telemetry,dry_run}') is not distinct from 'true'::jsonb
      and (report#>'{telemetry,broker_connected}') is not distinct from 'false'::jsonb
      and (report#>'{telemetry,order_execution_enabled}') is not distinct from 'false'::jsonb
      and coalesce(report#>>'{telemetry,mode}','') in ('dry_run','backtest')))
);
-- The existing V50 reporter sends only a workspace ID. Never guess among accounts.
create unique index rp_bot_one_observer on public.rp_bot_accounts(workspace_id)
  where observer_nonce is not null;
alter table public.rp_bot_accounts enable row level security;
revoke all on public.rp_bot_accounts from public, anon, authenticated, service_role;
grant select, insert, update on public.rp_bot_accounts to service_role;

-- Reserved for a separately verified, account-scoped licence issuer. No browser
-- write policy, webhook, plan mapping, checkout or order permission in this release.
create table public.rp_bot_licenses (
  account_id uuid primary key references public.rp_bot_accounts(id) on delete cascade,
  entitlement text not null check (entitlement in ('research_plus','hosted_demo')),
  valid_from timestamptz not null,
  valid_until timestamptz not null check (valid_until > valid_from),
  revoked_at timestamptz
);
alter table public.rp_bot_licenses enable row level security;
revoke all on public.rp_bot_licenses from public, anon, authenticated, service_role;
grant select on public.rp_bot_licenses to service_role;
