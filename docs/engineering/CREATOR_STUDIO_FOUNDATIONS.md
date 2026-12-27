# Creator Studio foundations — preview review
Base: approved 27 December commerce release. This is an independently designed Red Planet workspace; no third-party streaming UI or proprietary code is copied.

## Implemented in this increment
- Public music catalogue includes stable release identifiers, artist/release filters and ordered release playback. Legacy assets without release IDs remain individual tracks; no implied album or ownership.
- Authenticated AI history uses cursor-based pagination for conversations and messages, preserving RLS and account ownership. Existing plans, model consent and usage controls remain intact. Export includes the currently loaded history; the UI explains how to load more.
- Approved knowledge search uses the PostgREST websearch full-text operator, bounded OR terms and query-relevant excerpts rather than only the start of each document. No extra provider requests.
- No schema, storage quota, payment or production changes.

## Next engineering stages (not shipped)
1. Private creator projects with collaborators, producer/artist profiles backed by account ownership, multi-track album/EP submission, validated upload manifests and rights/credit declarations. Keep drafts private; approve each release and delivery asset before publication.
2. Catalog/streaming pagination at scale, video processing with an approved provider, playback telemetry, artist/producer discovery, user-owned playlists and optional private listening history. Never expose masters; handle expired signed URLs and removal.
3. Beat marketplace: producer-owned authorized beats, preview files, explicit license terms/version, availability, receipt and rights; no paid fulfillment until live Stripe, sales tax and signed idempotent webhooks are verified. Album/EP review pricing requires business approval; do not invent paid amounts. No automatic royalties or payouts until agreements and settlement reconciliation are approved.
4. AI Studio: source-grounded retrieval across larger authorized documents (chunked indexing; selective embeddings only with consent), chat history search, project-level memory controls, quotas and retention, provider quality evaluation, answer citation checks, streaming responses, and cost monitoring. Verify model capabilities and provider deployment configuration before adding tools; no unsupervised actions or promise of perfect accuracy.
5. Studio collaboration: secure storage quotas per plan, direct resumable uploads, waveform/metadata, versioned project files, comments and permissions; composition/export only from original or licensed user assets. Assess storage/egress/transcoding and model costs before expanding quotas.

## Acceptance gate
Run CI lint, typecheck, build and tests. In a protected preview with development data, verify older conversation pages with identical timestamps, invalid cursors, cross-account denial, long history export, retrieval of later relevant passages, release ordering, search/filters and playback on mobile. Confirm signed media links are never persisted or shared as public URLs, no draft data exposed, and no payment or AI cost limits changed. Review before merging or deploying.
