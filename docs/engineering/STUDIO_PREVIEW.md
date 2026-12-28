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
3. Choose **Send to test review** to exercise editorial intake for free. Alternatively, on a different draft, an allowlisted Stripe tester can use test checkout if configured. When the event is verified the backend inserts all the tracks as one transaction. Never trust a success redirect. No order can use both paths.
4. At /admin-music.html, sign in through /account.html as an editor or administrator. Validate the artist's rights, notes and master. A moderator can request a change or reject. Select a separate approved delivery copy to publish in development. The decision locks a single submission and checks its version. An interrupted legacy draft can only be reused for that same submission. Verify a second attempt cannot duplicate it.
5. On /music and /listen, confirm only the approved song appears. Play, seek, pause, switch songs, save an album and check mobile controls. Confirm an unpublished track cannot get a fresh delivery URL. Existing signed stream links expire in one hour. Streaming does not provide copy protection.
6. A signed-in client can report a 30-second listening sample. Counts are deduplicated per listener, track and UTC day. Treat them as analytics only. Before paying artists, define the rate, rights and split agreements, fraud checks, reporting, privacy retention and settlement process. The download path requires a reviewed live migration, full published album, rights approval, separate verified receipt, revocation checks and protected delivery. Purchase issuance and payouts are absent.

## Storage and release operations

The maximum double album intake is 1,016 MiB with both covers. Budget separately for delivery copies, covers, unrelated projects and bandwidth. Track actual Storage and egress use in the Supabase organization dashboard. For scale, add resumable transfers, abandoned-upload reconciliation and playback load tests before opening public intake. Avoid deleting private files based on age alone. Reconcile database references and ambiguous uploads first.

The studio SQL migrations run in order from studio_orders to music_review_publish to studio_signals. The AI Lab migration is independent. Test with synthetic users, the service role, an unrelated artist, a separate reviewer and an anonymous catalogue reader. Check the price, owner, media identity, stale decisions and repeated events. Keep any live switch in a separate reviewed deployment. The test Stripe flow needs the existing sandbox environment, exact approved preview origin, test users, active tax configuration and webhook delivery. Never mix live and test keys. For rollback, restore the preceding preview and retain private data for review.

## Assistant and training

Check short and long replies, stop, scroll up and use Latest reply while streaming. Free, Recommended and Pro voice limits are 2, 6 and 20 minutes with matching MiB limits. Large audio may be stored even when too large for the configured model. Verify the microphone and output on target browsers. Pro web search requires OpenAI, the web-search feature flag and explicit question-level consent. Server credentials and usage controls must be configured before model calls.

At /career/ai-lab submit a scored critique and correction using synthetic content. An independent reviewer can request a revision or accept the work at /admin/ai-knowledge. Only an opt-in correction may be copied to a knowledge draft. Review and publish that draft separately. Published knowledge supports retrieval. This does not fine-tune a model or enroll private chats, uploaded recordings or files in a training dataset.
