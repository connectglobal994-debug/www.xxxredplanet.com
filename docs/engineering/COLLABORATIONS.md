# Red Planet creator collaborations

## From a campaign to a published credit

1. Share a link to /collaborations?utm_source=instagram&utm_campaign=first_release#inquiry. The review desk generates links for each campaign. Use non-personal slugs. These tags identify submitted proposals only. They are supplied by the visitor and cannot establish identity or verify a conversion.
2. Sign in through /account, submit a private proposal and select public listing and marketing separately. A profile needs a display name and bio. Social profile links are optional. No social password, media rights or publishing access is requested.
3. Open /collaborations#review as a different reviewer. Check identity, the public profile, links and permission. Write the applicant response in Reply and keep internal observations in Staff notes. Use Awaiting reply to ask a question. The applicant can answer once in My proposals. A response moves the proposal to In discussion. The private record holds up to 12 exchanges per proposal. Accepting and listing are separate decisions. One listing per account is supported.
4. In /music/submit save a private release, choose Add or manage track credits, select a track, a listed profile and a role. In /collaborations#credits the collaborator accepts or declines. A profile link appears on /listen only after the release has passed the existing payment and publication checks. A credit never grants a payout, access to masters or a role on staff.
5. A marketing manager, social manager, administrator or platform owner can prepare a private campaign at /growth/connections#campaigns. Only opted-in active profiles are eligible. A verified connected destination is required to submit the caption for separate approval. No social provider is called. A Metricool account connection is independent of website channel records.
6. Check My proposals to withdraw a listing or promotion permission. Revocation cancels unsent associated drafts and pending jobs. Previously published content or external copies require separate follow-up. Unlisting revokes pending and accepted track credits. Re-listing does not restore old permissions.

## Release checklist

The migrations are ordered after the Studio and account billing changes. Apply collaboration_directory, music_credits, collaboration_promotion and collaboration_replies together with the new account-backed UI. The first migration replaces direct client access to collaboration_inquiries. Keep the legacy redirects active and do not roll back to the old direct-write forms. Preserve the original rows and audit trail.

Use supabase/tests/collaboration_workflow.sql on development only. It runs in one rollback transaction with temporary accounts, a synthetic track, a local channel row and an approval job. No post is dispatched. Also run the full repository checks. Before a commercial launch, exercise separate real artist and reviewer accounts with authorized media, confirm the chosen profile and campaign permissions, and verify channel credentials and provider delivery independently. This preview branch includes sandbox-only billing from its parent and must not be promoted as a live store.
