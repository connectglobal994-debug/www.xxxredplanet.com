# RED PLANET Trading Center — Engineering Specification

## Engineering update · 28 December 2026

The production website and Windows engine are separate systems. This branch adds two read-only paths from Mission Control 50.0. Keep the Windows watchdog and MT5 outside the website. The research workflow requires neither of them.

| Path | What appears on /trading | What establishes trust |
| --- | --- | --- |
| Signed-in JSON import | Latest Stage 6 score or a simulated dry-run snapshot per demo slot | Local exporter checks the files. The website treats the result as self-reported and validates shape, account, mode, age and ordering. |
| V50 command-line observer | Latest Stage 5 archive integrity and time received from the reporter | HMAC authentication of the original bytes, one paired slot per workspace, and an atomic sequence check. This does not certify returns or broker status. |

### Connect a research account

1. Sign in to the portal, open Trading Center and add a demo account. The five slots are for organizing research. Existing workspace risk limits remain shared across slots and cannot place an order.
2. Follow the [Windows exporter instructions](../integrations/red_planet_bot/README.md) for Stage 6. The download endpoint requires sign-in. Import only the sanitized JSON. A new import replaces that slot's prior report. Keep original research archives locally.
3. For automatic Stage 5 integrity reporting, configure an independent random 32-byte server secret encoded as 64 hexadecimal characters in the environment variable `RP_OBSERVER_MASTER_KEY`. Keep this server-only and separate across environments. Do not use a Supabase key. The missing-key state disables only automatic pairing. A protected preview that requires a Vercel browser login will not admit the independent Python client. Do not remove preview protection.
4. With the key configured on an allowed host, choose one account, pair and download the one-time download of the settings file. Merge its three entries into the local private `.env.mission` file, preserving the Telegram settings. Never commit either file. Delete the download. The app loads that file with python-dotenv. OS environment variables take precedence. The stored reporter secret works until revoked or rotated.
5. From the project folder in the existing virtual environment, run `python -B app.py --check` first. Then use `python -B app.py --test website` for one signed delivery. Expect Accepted and the matching slot on the site. The optional `--watch website` process reports periodically. Stop it with Ctrl+C. Streamlit remains local on 127.0.0.1. No public tunnel or broker login is required.
6. To disconnect, revoke the pairing in Trading Center and remove the three local observer settings. Revocation clears the latest observation and the server rejects previously signed messages. Rotate a compromised environment master and revoke existing pairings before reissuing them.

### Implementation and verification

- Apply `20261228202528_trading_research_accounts.sql` to development first. It adds only research accounts and a reserved licence table. Both have RLS and no direct user access. The portal verifies the Supabase account and resolves its workspace server-side. Only the service role can write research snapshots. The website has read-only privileges on licences.
- `/api/trading/accounts` supports numbered account creation, report import, pair/revoke and demo interest/withdrawal. Interest is a reversible flag, never a broker onboarding submission. Requests from outside the current origin are rejected. Reports have a two-minute freshness window, a 30-second clock tolerance and a separate observation time. Old source data stays old even after export.
- `/api/trading/observer` accepts only the signed V50 backtest envelope. The sender identifies one workspace. A unique database index permits only one paired destination per workspace. The signing key is derived from the server master, workspace, account and a replaceable random nonce. Each write rechecks the nonce and sequence.
- `rp_bot_licenses` reserves account-scoped, expiring entitlements independent of the AI membership plans. There is no trading product, price, licence issuer or checkout. A future authenticated broker authorization and a separately verified Stripe entitlement would both be required. Neither grants order authority.
- Run `npm test` with Python 3.10+ and Node 24+ in the checkout. The offline Python suite and synthetic cross-language tests require no MT5 or real account. Verify owner separation, duplicate delivery, expired reports, withdrawal, connection revocation and closed checkout on a test deployment. The Windows engine, real broker permissions, performance and billing require independent acceptance.
- Roll back by restoring the preceding deployment and removing the observer master from that environment. Keep the tables for reconciliation. Nothing here installs the Stage 6.3.3 repair preview or changes the bot, trader permissions or paid plans.

### Earlier design and future phases


## Product naming and scope
The product is **RED PLANET Trading Center**. It is not branded as, or named after, any example broker. External platforms are reference examples only; RED PLANET owns the customer experience, bot, subscriptions, account workspace and monitoring.

## Existing Python bot
The uploaded Mission Control V49.0 Streamlit app is a read-only operations dashboard. Its documented pipeline is:
AUDIT -> FEATURES -> REGIME -> STRATEGY -> RISK -> EXECUTION -> RECONCILE -> JOURNAL -> BRAIN -> MISSION CONTROL

It reads runtime, risk, execution, account, positions, history, activity, market, decision, position-management and journal telemetry. It explicitly does not connect to MT5 or place/modify/close orders. Keep this UI read-only. Python remains the authoritative engine for strategy, risk, execution and broker reconciliation.

Existing bot protections to preserve and test include persistent execution, duplicate-trade prevention, emergency halt, daily-loss limits, broker preflight, ambiguous-execution protection, position/stop-loss controls and offline fake-broker tests.

## Product modes: Demo and Live
The product must support both demo and live account modes in its architecture and account UX. Each broker account has an explicit environment and independently stored authorization.
- Demo: first integration target, safe acceptance testing, simulated or broker-provided demo funds.
- Live: real-money trading. It remains locked by default until account-owner opt-in, identity/permission verification, risk configuration, clear warnings, independent approval, and successful demo soak tests.
- Never silently convert a demo account into live.
- Never allow a browser request to flip the live flag or bot_enabled field.
- Store broker credentials/tokens only in a dedicated encrypted server-side secret store. Never return them to the browser or put them in n8n workflow data.
- Every account has independent max daily loss, risk per trade, maximum positions, allowed instruments, trading hours, kill switch and audit trail.
- Account ownership and plan entitlement must be checked server-side on every request.

## Bot distribution and commercial access
Support these commercial access models:
1. Subscription to use the hosted RED PLANET bot on a managed account.
2. Licensed bot access for a customer's own supported broker account, subject to compatible deployment and license checks.
3. Team/enterprise seats with assigned accounts, roles and usage limits.

Required backend domains: plans, entitlements, subscriptions, invoices/payments, license keys or signed entitlements, account bindings, device/session limits, renewals/cancellations, usage metering, support status and immutable audit events. Billing state alone must never grant broker permissions. Payment webhooks must be signature-verified, idempotent and reconciled.

## Python service bridge
Expose a private, authenticated, versioned read-only API first:
- /health (liveness only; no secrets)
- /v1/telemetry (schema version, generated_at, account binding, engine status, pipeline stages)
- /v1/account (mode, broker/server identity, balances and margin)
- /v1/positions and /v1/history
- /v1/risk (limits, current drawdown, halt state/reason)
- /v1/events (decisions, order lifecycle, reconciliation)

Validate payload schema, account ownership, timestamp freshness, monotonic event sequence, and mode. Reject stale, malformed, replayed or cross-account data. Website server calls Python over authenticated private transport. Dashboard is read-only; execution commands are out-of-scope until separate authorization, idempotency, approval and failure-injection tests pass.

## Broker adapters
Use a common internal interface for market data, account metadata, positions, order/contract proposal, submit, cancel/close and reconciliation, but keep each broker's semantics in a separate adapter. Never assume all brokers use MT5 order types, lot sizing, symbols, stop rules or execution lifecycle.

## n8n and automation
Use n8n for heartbeat and offline alerts, daily risk/performance summaries, deployment notifications, incident ticketing, approved account onboarding, billing lifecycle events and staff notifications. Do not use it for tick-level signals, strategy calculation, risk approval or broker order execution. Workflows must use scoped credentials, webhook signature validation, idempotency keys, retry/backoff, dead-letter handling, approval gates and audit logs.

## AI and self-healing boundaries
AI tools (OpenAI/ChatGPT, Gemini and Claude where configured and licensed) are providers behind a server-side model gateway. Build provider adapters, model registry, per-department assistants, retrieval with source citations, evaluations, rate/cost limits, access control and audit logs. No provider API key belongs in browser code.
Self-healing means safe diagnosis and bounded recovery: detect health failures, collect redacted diagnostics, restart only approved stateless workers, retry idempotent jobs, roll back a failed preview deployment where authorized, open an incident and notify an owner. It must not edit production code, alter database schemas, deploy to production, change trading risk, or resume a halted bot without a human-approved change and auditable tests.

## Release phases
1. Read-only Python telemetry bridge, authenticated Mission Control, health/freshness tests.
2. Demo broker adapter, account isolation, monitoring, execution simulation and soak tests.
3. Bot subscriptions/licensing and payment sandbox, webhook verification, entitlement tests.
4. Live-mode controls and broker execution only after legal/provider checks, independent risk review and explicit release approval.
