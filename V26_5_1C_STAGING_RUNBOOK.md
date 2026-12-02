# AMPLOP V26 consolidated staging runbook (owner execution)

This is a preparation for owner execution only. Do not run against production. Do not apply `202612010001_amplop_v26_schema.sql` again; the owner reports it is already applied in isolated `amplop-s1-staging`.

## Migration state and exact order

Owner-reported applied migration in isolated `amplop-s1-staging`: `202612010001_amplop_v26_schema.sql`. This is not independently verified here and must never be reapplied. Workspace migrations below are unapplied and require owner review/manual execution, in exact dependency order:

1. `202612010002_v26_auth_identity.sql`
2. `202612020001_v26_guest_engine.sql`
3. `202612030001_v26_admin_operations.sql`
4. `202612040001_v26_content_publication.sql`
5. `202612050001_v26_rsvp.sql`

Stop on any migration error. Rollback-only fixture sequence: base `v26_schema_security.sql` only when base state is known; guest engine; guest quota concurrency setup/calls; admin operations; then content/RSVP checks after fixture review. Never drop schema or production data.

## Before applying

1. Confirm the Supabase dashboard project is `amplop-s1-staging` and verify the existing 11 V26 tables and RLS state with the V26.5.1A preflight in `V26_SCOPE.md`.
2. Review `supabase/migrations/202612020001_v26_guest_engine.sql`, especially the restored expiry constraint, membership revocation actor extension, qualified locked quota update, and `service_role` function grants. Confirm both dropped checks from `202612010001` remain equivalent: revocation timestamp/actor pairing and expiry after creation. Stop if the existing schema differs from `202612010001`.
3. Provision two separate 32-byte random base64url server-only keys as `V26_GUEST_TOKEN_DIGEST_KEY` and `V26_GUEST_ENCRYPTION_KEY`; set `V26_GUEST_ENCRYPTION_KEY_VERSION=1`. Keep them out of browser variables, SQL, logs, source control and `.env.local` disclosure. Define a tested key rotation and recovery process before real guest issuance. Do not enable guest routes until these exist.
4. Prepare synthetic Auth users with active, suspended and unknown identities; two isolated client projects; and a quota with a small test grant. No real customer records.

## Apply and verify

1. Copy only `supabase/migrations/202612020001_v26_guest_engine.sql` into the SQL editor after confirming the target project. Execute once. If it errors, stop; do not blindly retry.
2. Check that all six `v26_guest_*` functions exist with `SECURITY DEFINER`, empty `search_path`, execution only for `service_role`, and that browser roles have no table or function grants. Confirm token and guest tables remain RLS-enabled. Run the effective-role SQL below and retain the output.
3. Execute `supabase/tests/v26_guest_engine_rollback.sql`. Expect no exception and confirm it ends with `ROLLBACK`; it tests registration, list, edit, retrieval, revoke, manual status, authorization failure, quota exhaustion, atomic failure, audit, and slot monotonicity.
4. Exercise `POST /api/v26/client/guests` using an authenticated synthetic client. Verify 43-character base64url token, unique digest, ciphertext decrypts only with matching token/guest/project AAD, and no plaintext token in database rows or logs. Verify list responses omit token and digest.
5. Test invalid names/phones and injected values; unknown, suspended, admin and cross-project identities; stale row versions; repeated edits (same token); revocation and failed retrieval of revoked tokens; manual sent/unsent audit records; token retrieval audit with no token/phone metadata. Race a membership/account/project suspension against registration, revocation, and retrieval; after the status-changing transaction commits, the guest RPC must not proceed under stale authorization.
6. Run `supabase/tests/v26_guest_quota_concurrency.sql` setup once, then its two independent calls in separate SQL sessions with distinct synthetic IDs and grant 1. Exactly one registration may succeed. Verify issued count equals grant and the losing call leaves no guest, token, distribution row, or audit. Clean up only isolated fixture data after checking FK references.
7. Confirm migration rollback behavior is disable-by-route only. Do not drop tables, functions, audit data, tokens or quota history.

## Evidence and gates

Record project identity, migration result, effective database-role privilege output, synthetic fixture outcomes, concurrent RPC results, key custodian/version and rollback/disable rehearsal. SQL text tests in the repository are not evidence of PostgreSQL runtime behavior. Do not use real guest data, send emails, deploy or proceed to V26.5.2 as part of this runbook.

## Effective role privilege query

Run after each V26 migration. Every row must show RLS enabled, no direct table privileges for browser roles or `service_role`, and execute only for `service_role` on guest RPCs. `has_function_privilege` evaluates effective role membership, so a true browser result is a failed gate even if a direct grant query appears empty.

```sql
select c.relname,
       c.relrowsecurity,
       has_table_privilege('anon',c.oid,'SELECT') as anon_select,
       has_table_privilege('anon',c.oid,'INSERT') as anon_insert,
       has_table_privilege('authenticated',c.oid,'SELECT') as authenticated_select,
       has_table_privilege('authenticated',c.oid,'INSERT') as authenticated_insert,
       has_table_privilege('service_role',c.oid,'SELECT') as service_select,
       has_table_privilege('service_role',c.oid,'INSERT') as service_insert
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind='r' and c.relname like 'v26_%'
order by c.relname;

select p.proname,
       has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute,
       p.prosecdef as security_definer,
       p.proconfig
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname like 'v26_guest_%'
order by p.proname;
```

## RSVP acceptance

- Approved values: attending, not attending, and no response. No row means no response. Token alone establishes guest identity; one row per guest invitation can be updated only while its token and published project remain valid. Message is optional, maximum 300 characters. No guest count/companion data is collected. Attendance totals count responding invitations.
- Test valid insert and update; invalid/random/expired/revoked/unpublished/inactive/missing-revision token rejection; project isolation and private dashboard summaries. Public responses must not reveal guest IDs, phone, token digest, message, or other RSVP records.
- Run form acceptance across all five designs, keyboard/mobile, message length boundary, retry/network failure, CSP, no-store and no-referrer behavior.

## Environment, key recovery, disable, and deployment gates

- Local/staging app configuration required by the documented routes: `APP_ORIGIN`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `V26_SESSION_ENCRYPTION_KEY`, `V26_GUEST_TOKEN_DIGEST_KEY`, `V26_GUEST_ENCRYPTION_KEY`, and `V26_GUEST_ENCRYPTION_KEY_VERSION`. Set secret values only in the managed server environment; do not print or paste them into tickets or SQL.
- Store independent encrypted backups of both guest keys and their version metadata under the owner’s approved secret custodian. Test restoration in isolated staging. Rotate encryption by decrypting/re-encrypting each ciphertext with the original token AAD and a fresh nonce, preserving token digest/URL; retain the previous version until row counts and retrieval checks pass. Digest key rotation requires a separately designed digest migration and must not be done by simply replacing the key. Loss of the encryption key makes previously issued tokens unretrievable; pause registration/retrieval and restore the matching backed-up version.
- Disable by turning off V26 guest API/public routes and magic-link entry points. Do not drop schema, tokens, quota history, or audit records. Re-enable only after staging checks pass.
- Deployment checklist: configured HTTPS origin and auth redirect allowlist; secret-only environment variables; shared refresh-token rotation coordination and distributed rate limiting; route log redaction for bearer-token paths; database migration owner review; backups/restore evidence; CSP and five-design/audio/reduced-motion browser checks; private Admin Studio and drafts excluded from artifacts; no unsupported RSVP claim.
- Remaining blockers: unapplied migrations and unverified DB/Storage policies; distributed rate limiting; cross-instance refresh coordination; token redaction at application/proxy/edge/analytics/APM layers; media authorization, lifecycle and orphan cleanup; secure onboarding retry and email verification/provider evidence; key recovery; owner/legal decision on RSVP message and other data retention (no period invented); CSP/browser/device and artifact acceptance; backup/restore; rollback-by-disable rehearsal; owner staging and release sign-off. Local implementation does not establish production readiness.