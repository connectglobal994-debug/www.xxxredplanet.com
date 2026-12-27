# Stripe membership and music review rehearsal

The public release offers free accounts, music submissions and enquiries. The payment routes reject live keys and require an approved preview and development database. Historical provider transactions remain separate.

## Offers

All prices are USD, per unit and inclusive of applicable tax. Recommended costs $20 per month and Pro costs $42 per month. Private music submission is free. Optional feedback costs $10 once for a submitted track and carries no publication promise.

## Preview setup

1. Use branch `release/red-planet-commerce-20261227` on the redplanet-preview project with development Supabase `jizyoxviuaegmihezaih` and both sandbox migrations. Keep both ledgers isolated from production.
2. Configure the branch-scoped server variables `STRIPE_TEST_PRICE_RECOMMENDED`, `STRIPE_TEST_PRICE_PRO`, `STRIPE_TEST_PRICE_REVIEW`, `RP_STRIPE_TEST_SITE_URL` (the exact HTTPS preview origin), and `RP_STRIPE_TEST_USER_IDS` (approved development account UUIDs). Store `STRIPE_TEST_SECRET_KEY` and `STRIPE_TEST_WEBHOOK_SECRET` in Vercel as sensitive values. Verify tax registrations and product codes separately.
3. Configure a test snapshot endpoint at `/api/billing/stripe/webhook` using API version 2024-06-20. Verify that Stripe can reach the signed route without exposing the rest of the preview. Subscribe to checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, invoice.paid, invoice.payment_failed, customer.subscription.deleted, charge.refunded and charge.dispute.created.
4. Enable `RP_STRIPE_TEST_ENABLED` with value `true` on that preview once ready. Redeploy and verify the checks at `/admin/payments`. Use test data only. The rehearsal allows one subscription attempt per test account and one review attempt per submitted track. Reopen an existing open session or use a fresh test fixture after expiry or failure.
5. Check success, cancellation, rejected payments, expiry, signed retries, duplicate events, partial refunds, disputes and invoice renewals. A redirect alone never fulfills a purchase. The test ledger is disposable and is removed with its test user or submission.

## Commercial release

Before accepting real payments, verify live merchant capabilities, taxes, prices and settlement. Implement a separate production ledger that retains financial records independently, reconciles subscriptions and invoices, supports cancellations, refunds and retries, and fulfills reviews only for eligible submissions. Verify production authorization and duplicate protection. Artist royalties and transfers require separate agreements and payout onboarding.
