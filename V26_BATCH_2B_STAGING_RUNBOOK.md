# AMPLOP V26 Batch 2B staging runbook

Owner execution only. Use a new isolated synthetic staging project. The owner reports `202612010001_amplop_v26_schema.sql` was already applied to `amplop-s1-staging`; never reapply it. No production data, live email, deployment, or customer accounts during these checks.

## Migration order

Review and apply once, one at a time, stopping on any error:

1. `202612010002_v26_auth_identity.sql` (if not already applied): verified identity resolver.
2. `202612020001_v26_guest_engine.sql`: guest lifecycle, atomic quota registration and token handling.
3. `202612030001_v26_admin_operations.sql`: admin account/project/quota operations.
4. `202612040001_v26_content_publication.sql`: drafts/publications, public token resolver, media metadata, Storage buckets/policies and resend authorization.

Before migration 4, inspect Supabase Storage schema privileges and existing policy names. Review its bucket upserts and named policy changes against the isolated project. The private `v26-invitation-media` bucket is accessible only via server service-role calls; `v26-published-media` is public-read and receives copies only during explicit publication. Both allow only WebP images and MPEG/WAV/OGG/MP4 audio with an 8 MiB bucket cap; application and metadata limits are 2 MiB for images and 8 MiB for audio. Public media is intentionally retrievable by anyone with its URL, so do not put private or draft-only material there. Verify no client upload, update, list or private-object read is allowed. Existing SQL/storage runtime has not been exercised locally.

## Environment variable names

Configure only in the managed server environment; never paste values into source, SQL, logs or tickets:

- `APP_ORIGIN`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server only)
- `V26_SESSION_ENCRYPTION_KEY`
- `V26_GUEST_TOKEN_DIGEST_KEY`
- `V26_GUEST_ENCRYPTION_KEY`
- `V26_GUEST_ENCRYPTION_KEY_VERSION`

The service role is currently required for server-mediated private Storage upload/read and V26 RPCs. Never expose it through browser bundles or public environment variables.

## Database and storage checks

- Confirm base V26 tables are present and RLS enabled. Effective privileges for `anon`, `authenticated` and `service_role` must remain denied on V26 tables; security-definer functions are the only access path and should execute only as intended.
- Run rollback fixtures in dependency order: `v26_schema_security.sql` only if its base migration state is known and it is still appropriate; then guest, admin and content rollback fixtures. Add a rollback-only content fixture for public resolution denial/success and media metadata ownership/type/size checks before staging migration 4 is accepted.
- Run the two-session guest quota race and verify exactly one success for one available slot; a failed transaction leaves no guest, token, distribution row or audit row.
- With synthetic projects A/B, verify token A cannot resolve project B, and invalid, expired, revoked, inactive guest, suspended/unpublished project, and missing revision all return no result. Confirm successful resolution returns only guest display name, published snapshot and revision; no IDs, phone, list, digest, ciphertext, draft or quota.
- Verify object keys are project-prefixed, opaque, unique, type/size checked, and bound to active admin identity in metadata. Test spoofed MIME, executable/SVG/HTML, traversal keys, cross-project key, empty and over-limit payloads. Verify metadata records the expected SHA-256 and only the published bucket is public.
- Check audit metadata and application/proxy logs contain no bearer token, email links, phone number, invitation body, private object URL, or uploaded content.

## Email onboarding checks

- Configure the Supabase email template to use the fixed callback `/api/v26/auth/callback`, the supported email OTP token hash, and the exact HTTPS `APP_ORIGIN` allowlist. Do not enable user creation from sign-in.
- Use a synthetic unconfirmed client identity. Admin resend must target only an active V26 membership and must never confirm the Auth user. Repeated resend requests should remain safe; request a new link when a link is expired or consumed.
- Verify unknown, already verified, suspended, closed, and unassociated Auth users cannot be activated by resend. Confirm identity becomes usable only after OTP verification and the server-side V26 identity resolver succeeds.
- Configure a non-sending/local provider mode for local tests. Do not trigger real messages as part of this runbook until the owner explicitly authorizes provider testing.

## Browser acceptance

Use synthetic identities and all five templates: `secret-letter`, `cinematic-romance`, `wedding-editorial`, `enchanted-garden`, `our-story`.

1. Admin creates client/project, imports or edits content, saves, previews, publishes and sees an immutable revision.
2. Client requests email verification, completes it in the same browser, logs in, registers a guest within quota and sees the personalized link.
3. Copy and WhatsApp handoff use `/invite/{opaque-token}`. No phone appears in URL. The guest route shows the correct name and the active published revision; long/Unicode/markup-like names render as text.
4. Repeat after publication revision: the URL stays stable and content advances. Unpublish, revoke, expire, suspend, or use a random token: invitation fails closed without leaking which condition occurred.
5. Verify each template retains its assets, animation, native scrolling, skip/replay, reduced-motion behavior, and music interaction constraints. Inspect CSP, cache/referrer headers and browser console. Check image/audio URLs load from the published bucket.
6. Confirm Admin Studio and private drafts are absent from deployment output. Preview is authenticated/no-store. Guest route is no-store/no-referrer/noindex and token paths are redacted at edge, proxy, analytics and APM layers.

## RSVP policy blocker

Do not submit or display V26 RSVP until the owner approves the exact response values, guest-count/seat semantics, response editing rules, any deadline, and attendance monitoring definitions. V25 RSVP routes/schema do not satisfy this requirement. Once policy is approved, add a separate additive migration and endpoint tests for lifecycle, project/guest isolation, abuse controls and dashboard summaries before enabling the UI.

## Distributed session and rate controls

The current refresh serialization and magic-link IP limiter are process-local. Before multi-instance or serverless staging/release, replace them with shared atomic coordination and a distributed limiter (for example a managed Redis/KV or database-backed atomic limiter) with trusted proxy IP derivation, per-IP and per-email buckets, expiry, bounded storage and generic responses. Test parallel refresh across separate instances, link floods, spoofed forwarding headers, fail-closed behavior, and recovery after limiter outages. Do not rely on in-memory locks for production.

## Key recovery, privacy and release gates

- Back up session, guest digest and guest encryption keys separately under approved encrypted custody; record key version and recovery owner. Test restore only in isolated staging. Encryption rotation must preserve token URLs and verify all ciphertexts before retiring old keys. Digest-key rotation needs a planned digest migration; never replace it in place. Lost encryption keys prevent token retrieval.
- Define retention/deletion and privacy notices for guest names, optional WhatsApp numbers, invitation media, bearer-link access, audit data, expired projects, and public media copies. Establish object cleanup for abandoned uploads and revisions without deleting quota/audit history. Obtain owner/legal review for applicable privacy obligations.
- Release blockers include unapplied migrations, untested Storage policies, unknown RSVP policy, distributed rate limiting and session refresh coordination, key recovery evidence, privacy/retention decisions, log redaction, CSP/browser/device checks, backups/restore, artifact inspection, rollback-by-disable rehearsal, and owner staging acceptance. Passing local tests is not production readiness.
- Roll back by disabling V26 routes/features and preserving schema, revisions, guest tokens, quotas and audits. Do not drop tables or public media until retention and link invalidation consequences are reviewed.