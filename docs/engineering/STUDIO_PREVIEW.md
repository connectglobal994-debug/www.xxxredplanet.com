# Red Planet Studio acceptance guide

## Preview scope

This change depends on the release and deployment boundaries from #79. The preview uses the development Supabase project. Keep production and development credentials separate. Leave the preview protected. Never promote this branch as a live storefront. Outside the configured preview, new orders are closed, including the old free submission API. Existing releases keep their review history.

| Artist submission | Audio | Price in USD |
| --- | --- | --- |
| Single | 1 recording | $5 |
| Album or song bundle | 1–10 recordings | $10 |
| Two albums | 1–10 per album | $20 |

These are one-time fees. Membership benefits, optional written feedback at $10 per track and listener purchases are separate. Drafts are free. Artist permission for future downloads records interest only. Submission never supplies a purchase entitlement, payout or release approval.

## Rehearsal

1. Open /music/submit with a development account. Sign in from the new tab and return. Select the package and add authorized masters and artwork. Each audio file must be at most 50 MiB and each cover at most 8 MiB. Check the order and local previews. Credit contributors, list sample clearance and disclose any AI use.
2. Save the private draft. Each file travels directly to private Supabase Storage with a scoped signed URL. Leave this browser tab open to retry failed transfers. Confirmed uploads are reused during that attempt. There is no byte-level resume after reloading the page. Discarding an unsubmitted draft releases its file reservations before cleanup.
3. With an approved test account, choose **Pay and submit** or prepay from /account before selecting files. A credit belongs to that user and covers one package of the same type. One open advance order is allowed per package. Use a verified credit on a matching draft. The backend checks Stripe again before spending it and records the credit and all tracks in a single transaction. Verify wrong packages, unrelated accounts and duplicate submissions fail. The old unpaid rehearsal is closed. Returning from checkout alone grants nothing.
4. At /admin-music.html, sign in through /account.html as an editor or administrator. Validate the artist's rights, notes and master. A moderator can request a change or reject. Select a separate approved delivery copy to publish in development. The decision locks a single submission and checks its version. An interrupted legacy draft can only be reused for that same submission. Verify a second attempt cannot duplicate it.
5. On /music and /listen, confirm only the approved song appears. Play, seek, pause, switch songs, save an album and check mobile controls. Confirm an unpublished track cannot get a fresh delivery URL. Existing signed stream links expire in one hour. Streaming does not provide copy protection.
6. A signed-in client can report a 30-second listening sample. Counts are deduplicated per listener, track and UTC day. Treat them as analytics only. Before paying artists, define the rate, rights and split agreements, fraud checks, reporting, privacy retention and settlement process. The download path requires a reviewed live migration, full published album, rights approval, separate verified receipt, revocation checks and protected delivery. Purchase issuance and payouts are absent.

## Storage and release operations

The maximum double album intake is 1,016 MiB with both covers. Budget separately for delivery copies, covers, unrelated projects and bandwidth. Track actual Storage and egress use in the Supabase organization dashboard. For scale, add resumable transfers, abandoned-upload reconciliation and playback load tests before opening public intake. Avoid deleting private files based on age alone. Reconcile database references and ambiguous uploads first.

The studio SQL migrations run in order from studio_orders to music_review_publish to studio_signals. Apply ai_checkout_retry after stripe_test_billing and studio_prepay after studio_orders. The AI Lab migration is independent. Test with synthetic users, the service role, an unrelated artist, a separate reviewer and an anonymous catalogue reader. Check the price, owner, media identity, stale decisions and repeated events. Keep any live switch in a separate reviewed deployment. The test Stripe flow needs the existing sandbox environment, exact approved preview origin, test users, active tax configuration and webhook delivery. Never mix live and test keys. For rollback, restore the preceding preview and retain private data for review.

## Assistant and training

Check short and long replies, stop, scroll up and use Latest reply while streaming. Free, Recommended and Pro voice limits are 2, 6 and 20 minutes with matching MiB limits. Large audio may be stored even when too large for the configured model. Verify the microphone and output on target browsers. Pro web search requires OpenAI, the web-search feature flag and explicit question-level consent. Server credentials and usage controls must be configured before model calls.

At /career/ai-lab submit a scored critique and correction using synthetic content. An independent reviewer can request a revision or accept the work at /admin/ai-knowledge. Only an opt-in correction may be copied to a knowledge draft. Review and publish that draft separately. Published knowledge supports retrieval. This does not fine-tune a model or enroll private chats, uploaded recordings or files in a training dataset.

## Connecting the preview

- The account page reads the signed-in user from Supabase. Studio requests use the verified user ID on the server. A release request never sets its owner or price. Access and refresh tokens stay out of checkout URLs. Order metadata contains opaque references. Files remain private in Storage.
- Set the sandbox credentials in the protected preview branch environment only. The server expects STRIPE_TEST_SECRET_KEY, STRIPE_TEST_WEBHOOK_SECRET, STRIPE_TEST_PRICE_RECOMMENDED, STRIPE_TEST_PRICE_PRO and RP_STRIPE_TEST_USER_IDS. The optional written review has its own STRIPE_TEST_PRICE_REVIEW. Use the assigned Vercel deployment URL or set RP_STRIPE_TEST_SITE_URL to the approved preview origin. Enable RP_STRIPE_TEST_ENABLED only after checking configuration.
- Configure a sandbox endpoint at /api/billing/stripe/webhook for checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, charge.refunded, charge.dispute.created, invoice.paid, invoice.payment_failed and customer.subscription.deleted. Verify the endpoint receives signed events while preserving preview access protection elsewhere. Use a stable branch URL and verify delivery after redeploys. Check tax settings and product categories before a checkout rehearsal.
- On /membership, test Recommended at $20 and Pro at $42 monthly with separate test accounts. Compare /account and /ai after cancel, return, successful payment and refund. A verified test subscription enables preview transcript export. Only a real server entitlement can change model usage. Paid production memberships, sales, artist earnings and transfers remain off.
- For voice conversation open /ai in a supported browser, opt in to microphone access and check speech output. Voice chat and uploaded audio notes are separate. Browser recognition may send audio to the browser vendor. An administrator can add messages or text from PDF, DOCX, TXT, Markdown, CSV, TSV and JSON via /admin/ai-knowledge. Text is extracted in a local worker. Review the imported sections and publish only approved material. Scans require OCR first.
- To test general answers, set RP_AI_MODEL_ENABLED, RP_AI_MODEL_PROVIDER, the matching provider key and model, and RP_AI_GLOBAL_DAILY_REQUEST_LIMIT for a dedicated test environment. Check /api/chat/status while signed in and select the named provider. Keep reference mode available without provider credentials. Confirm a private draft cannot appear in retrieved results.

## Stripe Tax sandbox verification

The December 29, 2026 test used six separate unpaid Checkout Sessions in the connected sandbox. All used USD, tax-inclusive prices and automatic tax. The test used synthetic references and never fulfilled a Studio order or an AI membership.

| Package | USD | Stripe Tax code in sandbox |
| --- | ---: | --- |
| Single, album, two albums | 5, 10, 20 | txcd_10000000 for automated processing |
| Optional written feedback | 10 | txcd_20060048 for consulting |
| Recommended monthly | 20 | txcd_10105001 for personal cloud AI |
| Pro monthly | 42 | txcd_10105002 for business cloud AI |

The Stripe products carry the last three codes. The Studio backend sends its code with inline product data, including prepayments. The initial sessions without tax codes failed. The corrected sessions returned hosted URLs with the /g/pay/ path, and automatic tax required a buyer location. A separate sandbox calculation with a synthetic New York billing address returned zero tax and `not_collecting`. No registrations were present. This result does not determine whether a seller needs to register or whether a product is exempt.

For a subsequent rehearsal, confirm the relevant tax jurisdiction and categories, then repeat the calculation and check the itemized results. Test hosted payment, signature verification, account ownership, retries and reversals through a configured preview. Keep checkout URLs, customer data and secrets out of logs.
