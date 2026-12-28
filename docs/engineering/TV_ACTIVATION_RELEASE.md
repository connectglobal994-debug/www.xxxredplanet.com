# TV and automation activation candidate

Staging only, built on PR 66. Commercial deployment and real membership billing remain locked. No external service request, checkout or paid stream is authorized by this candidate.

- TV: producer-owned uploads (MP4/WebM/MOV max 50MB; images max 10MB), register private assets, verified storage metadata, moderation and publication via approved role-verified server routes. Apply TV secure activation migration before enabling studio; the Mux table migration is required where absent. A separate signed provider webhook records status; only active public playback is exposed; test streams are not exposed by production. Video player uses native HLS when supported and locked HLS.js 1.6.15 with native MediaSource otherwise. Supabase and Mux media origins are explicitly allowed in the CSP; actual cross-browser playback still requires a rights-cleared test stream. Test with rights-cleared video and OBS by an authorized producer; no actual broadcast has run.
- Provider credentials: configure MUX_TOKEN_ID, MUX_TOKEN_SECRET, MUX_WEBHOOK_SIGNING_SECRET using Vercel secret settings in Preview. Test provisioning requires explicit RP_TV_TEST_PROVISIONING_ENABLED=true and owner confirmation. Production provisioning remains locked. Provider webhook endpoint /api/webhooks/mux. Stream keys are shown once and never persisted by the app; do not share them in chat.
- Automation: the request route now verifies individual integration readiness before creating an approval queue entry. Admin-only activation preflight is read-only; no n8n dispatch, no run record and no external messages. Existing approvals and callback signature checks still apply. Nine workflows need individual provider acceptance.
- AI: Free / Recommended (existing Basic entitlement) / Pro usage levels show shared server limits. The previous proposed monthly/annual prices remain unchanged. The global request-count cap is distinct from a dollar budget at the model provider; no billable request is sent without the existing model activation gate. Provider charges are separate from membership receipts. Neither checkout nor the main settlement bank account has been changed.

## RNN guide and playback

The public guide in `lib/tvGuide.ts` is a proposed daily plan in Africa/Nairobi. The clock advances through seven slots, including the overnight block. It never creates or publishes programmes. The draft channel names correspond to the following slugs.

| Channel | Slug | Proposed hours in EAT |
| --- | --- | --- |
| RNN News Network | `rnn-news` | 00:00–06:00 highlights, 06:00–09:00 morning, 12:00–14:00 midday, 20:00–00:00 evening |
| RNN Space & Science | `rnn-space` | 09:00–12:00 |
| WIN Music & Culture | `win-syndicate` | 14:00–17:00 |
| RNN Live Studio | `rnn-live` | 17:00–20:00 |

The guide links to a channel only if the public catalogue returns a matching slug with playable media. Production never queries Development for these drafts. Published programme times are displayed separately. A producer must still approve media, publish the parent channel and explicitly publish each due programme. Scheduled release remains manual.

For a preview rehearsal, verify an approved recording plays through its signed URL. Confirm a second recording can be selected. A live channel requires an active public Mux stream and a published, due live event. The preview player labels test streams. Production excludes them. Refresh rechecks the catalogue and requests fresh media URLs. A news outage should leave playback available, while a media outage should leave editorial content visible.

Run `node --experimental-strip-types --test tests/tvActivation.test.mjs tests/tvGuide.test.mjs tests/music-assistant.test.mjs` for the local checks. The tests mock provider and database responses. Verify playback on native HLS and HLS.js with an authorized source before broadcasting.
