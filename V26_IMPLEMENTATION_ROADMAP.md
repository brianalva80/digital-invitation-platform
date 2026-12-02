# V26.5 Implementation Roadmap

Batch 1B and Batch 2A are implemented locally. Owner authorization now covers Batch 2B local implementation of personalized invitation delivery, policy-compliant RSVP if an approved V26 attendance contract exists, verified client onboarding, authorized Supabase Storage integration, and integrated verification. Migration `202612010001` was applied manually by the owner in isolated staging; reported validation is owner-observed, not agent-executed. Never apply it again. Do not execute additive migration drafts, access credentials/customer data, send real email, configure external services, deploy, commit, or push. Stop after Batch 2B. Unknown RSVP attendance and modification rules remain a blocker and must not be invented.

## V26.5.0 Architecture & Guest Management Foundation (complete)

**Deliverables:** update `AGENTS.md` and `V26_SCOPE.md`; create `V26_GUEST_ARCHITECTURE.md`, `V26_GUEST_DATABASE_DESIGN.md`, and this roadmap.

**Acceptance:** active branch and clean worktree verified; role/permission matrix, entities/relationships, API proposals, auth/RLS, atomic quota and token lifecycle, static V14 integration, V25 compatibility, additive migration/rollback, privacy and unresolved policies documented; all prior V26 work preserved; documentation diff passes whitespace validation; no code/database/service/config/build/deployment changes.

## V26.5.1A Database Schema & Security Foundation (complete locally; staging owner-validated)

**Deliverables:** `supabase/migrations/202612010001_amplop_v26_schema.sql`; rollback-only synthetic fixture `supabase/tests/v26_schema_security.sql`; supporting documentation. Owner reports this migration was manually applied once in `amplop-s1-staging` and schema/RLS, direct privileges, rollback fixture, two-membership concurrency and cleanup checks passed. These results are not agent-executed evidence. Do not duplicate/apply the migration.

**Acceptance:** 11 V26 entities, project-consistency constraints, UUIDs/bounds/indexes/UTC timestamps, enabled RLS and revoked direct browser/service-role grants, quota checks and monotonic issued slots, no token plaintext, static fixture; historical V25 migrations untouched. Runtime evidence remains owner-observed.

## V26.5.1B Identity and scoped server operations (authorized local implementation)

**Production deployment blockers:** the in-process refresh lock and magic-link IP rate limiter coordinate only within one Node.js process. A multi-instance or serverless deployment needs shared refresh-token rotation coordination and distributed rate limiting before production use. Magic-link callbacks also require the initiating browser cookie; opening a link in another browser/device requires requesting a new link in that same browser.

**Deliverables:** invite-only email magic-link routes (`shouldCreateUser: false`); fixed callback and redirect behavior; server-verified Auth sessions in authenticated-encrypted HttpOnly cookies; role/membership/project checks against trusted V26 identity records; protected client/admin routes and logout; additive `202612010002_v26_auth_identity.sql`; targeted offline tests. RPC accepts an Auth user UUID only after server verification with Auth `getUser`, uses a fixed empty search path, and is executable only by service_role. Its key is used only by the server and never returned to browsers. No browser direct table grants.

**Acceptance:** unknown, suspended, closed and wrong-role identities fail closed; clients derive one account/project from active membership and cannot select another; admin identity derives only from the trusted admin registry; no client-supplied role/account authority; no open redirect or self-enrollment; session cookie is authenticated-encrypted, HttpOnly, SameSite=Lax and bounded to eight hours; service-role key is server-only. SQL remains unapplied pending owner manual review/execution. Auth email delivery and staging behavior are unverified.

## V26.5.1C Atomic registration and quota

Not authorized in this milestone. Guest registration and token issuance form one atomic transaction. CSV preview does not reserve quota; committed import must atomically validate and insert, allocate slots, and audit.

## Batch 1B Admin Backend & Operational Management (owner-authorized local implementation)

**Deliverables:** additive migration `202612030001_v26_admin_operations.sql`; admin-only RPCs/routes for onboarding, account lifecycle, quota adjustments, audit listing and account/project summaries; client-scoped quota summary; connected account/project/quota admin dashboard; staging rollback fixture and runbook. Account/project identity and all admin actors are verified server-side. Auth identities are provisioned unconfirmed without sending email; verified magic-link sign-in remains required.

**Constraints:** admin supplies order reference and stable site key because no generation/commercial rule exists. Existing schema has no persisted validated invitation-content/draft adapter. Batch 1B does not claim content editing, preview or publication. Auth service and PostgreSQL cannot commit atomically; compensation deletes newly provisioned Auth users after failed database creation, while retries find pre-existing identities.

**Verification:** local contract tests, `npm test`, typecheck, build and whitespace checks; SQL fixtures are prepared only. No PostgreSQL runtime/staging result is claimed until owner manually applies reviewed SQL in isolated staging and executes fixtures.

## Batch 2 Invitation Experience & Commercial MVP (Batch 2B authorized)

Batch 2A is complete locally. The owner authorizes Batch 2B local implementation of objectives C–G below. This authorization supersedes prior “stop after Batch 2A” language. The local codebase includes Admin Studio IndexedDB drafts, admin onboarding/account/quota operations, guest registration/token storage/dashboard operations, and content preview/publication. These are local implementation evidence only and do not prove staging acceptance or commercial readiness. No attendance rules may be inferred where the approved policy is silent.

| Phase | Current state | Acceptance needed |
| A. Content and persistence (Batch 2A complete locally) | Implemented locally: validated server drafts, private preview, immutable JSON revisions. | Batch 2B addresses media beyond snapshot limits; keep revisions immutable and test all five templates. |
| B. Preview and publication (Batch 2A complete locally) | Implemented locally: verified admin no-store preview, publish/republish/unpublish and audit RPCs. | Owner staging execution and acceptance remain required. |
| C. Personalized delivery (Batch 2B authorized) | Implemented locally: server computes token digest; a narrowly scoped service-only resolver returns only guest name and active immutable revision; `/invite/{token}` renders through the existing V14 engine and links feed copy/WhatsApp actions. | Owner must stage the resolver and validate invalid/revoked/expired/unpublished/isolation outcomes, proxy path redaction, CSP and browser behavior. |
3. **D. RSVP (owner policy approved; implemented locally)** | Additive response table, token digest-scoped atomic upsert RPC, bounded public endpoint, shared form in V14-rendered invitation responses and private client attendance summary. | Verify all five template flows, token lifecycle, isolation, CSP and staging behavior. No companion/count feature; statistics count invitations. |
| E. Client onboarding (Batch 2B authorized) | Implemented locally: admin-only resend verifies active membership and unconfirmed Auth identity, then requests invite-only OTP using fixed callback; provisioning stays unconfirmed. | Email provider template/allowlist and resend/retry behavior require owner staging validation; no local email was sent. |
| F. Media storage and release security (Batch 2B authorized) | Partial: additive migration introduces bounded private draft and public published buckets, media metadata/hash and 1 MB snapshot object-reference cap; publication validates media signatures/types/sizes and copies assets. | Storage SQL/policies and service-role behavior need staging review; public media is bearer-by-URL. Distributed rate limits, shared refresh rotation, key recovery, privacy and cleanup remain release blockers. |
| G. Integrated verification (Batch 2B authorized) | Implemented locally: behavioral contract/rendering suite included in `npm test`; suite count and build/typecheck run recorded for this checkpoint. | Owner-run DB/storage/browser staging acceptance remains required; SQL fixtures and runtime isolation are not agent-executed. |

### Batch 2 safety and staging gates

- Do not modify `202612010001_amplop_v26_schema.sql`, historical V25 migrations, `reference/v16/`, or generated `public/demo/studio-v14.html`. Prepare only additive migration drafts for owner review; never execute remote migrations from local implementation.
- Keep all private drafts and Admin Studio outside public deployment artifacts. Public token responses must not expose phone numbers, guest lists, dashboard data, raw token digests, or draft content. Preview must be authenticated and no-store; `noindex` is not access control.
- Never confirm an email automatically, send real email during local work, or treat an Auth user row as verified ownership. Provider configuration and acceptance use synthetic staging identities only.
- Do not enable or advertise RSVP before V26 rules and the V26 endpoint are implemented and verified. Do not claim commercial readiness before owner staging acceptance and release gates pass.
- Consolidated staging runbook must include every pending migration in dependency order, storage policies and synthetic SQL fixtures, concurrency/failure tests, required environment variable names (never their values), email verification/resend checks, five-template browser acceptance, artifact inspection, deployment prerequisites, rollback-by-disable, key recovery, and retained-data cleanup rules.

## V26 MVP closure and release-candidate preparation (authorized local milestone)

The owner superseded the previous stop-after-Batch-2B restriction. Implement the approved RSVP policy, integrated dashboard/template experience, and review critical operational blockers. New migrations remain unapplied until owner staging execution. This milestone ends at release-candidate preparation; do not claim production readiness without staging acceptance evidence.

RSVP policy: attending, not attending and no response; validated personalized token is the only guest identity; one updatable RSVP per guest while token/project are valid and published; optional message maximum 300 characters; no guest-count/companion support; statistics count responding invitations; RSVP data is private to authorized project users. Invalid, expired, revoked and unpublished tokens are rejected.

Unresolved approval decisions: RSVP/message retention and deletion timing; provider and contract for distributed rate limiting and cross-instance session refresh coordination; media publication revocation/orphan cleanup lifecycle; onboarding retry backoff and email provider verification evidence. Do not invent retention periods or commercial terms. Deployment/logging configuration requires staging evidence and owner operations review.

**Required checkpoint commands:** `npm test`, `npm run typecheck`, `npm run build`, `git diff --check`. Run locally only; do not access secrets or external services.

### Migration state

`202612010001_amplop_v26_schema.sql` is owner-reported applied once in isolated staging. Do not modify or reapply it. Workspace migrations `202612010002` through `202612050001_v26_rsvp.sql` are unapplied drafts until owner staging execution. Exact dependency order and fixtures are in `V26_5_1C_STAGING_RUNBOOK.md`.

### Release blockers to stage and resolve

- Distributed rate limiting for public RSVP, magic links and sensitive guest APIs.
- Cross-instance refresh rotation coordination.
- Bearer token redaction in app, proxy, edge, analytics and APM logs.
- Media authorization, publish/unpublish lifecycle and abandoned object cleanup.
- Secure onboarding retry, email verification/template and provider delivery validation.
- Effective database/Storage authorization, key recovery, privacy/retention approval, browser/CSP/device acceptance, backup/restore, artifact review and owner sign-off.

**Prerequisites:** owner resolves account/project cardinality, client enrollment/recovery/MFA, quota limits/import limits, phone normalization, retention, admin role source, staging ownership and rollback policy; architecture/security review approves migration and threat model. Use isolated synthetic staging only.

**Work:** add versioned tables and server-only functions; create admin/client membership mapping; secure Auth verification; RLS default-deny/grants; project/published-revision binding; quota adjustment audit; atomic add/import; guest edit/revoke/manual status; token digest/create/resolve primitives; bounded validation and rate limits. No V25 migration edits or payment dependency.

**Acceptance:** authorization tests deny unknown/suspended/cross-project users and client quota writes; RLS/grant tests executed as anon/authenticated/backend/admin roles; concurrent add/import never exceed grant; import is atomic on quota or validation failure; idempotent retries do not duplicate; edits preserve token; revoke rejects old token; quota adjustment requires admin and records actor/reason/delta; logs contain no PII/token; migration applies and rollback-by-disable is rehearsed without dropping data.

## V26.5.2 Client guest dashboard

**Prerequisites:** V26.5.1 verified in staging and dashboard data contract approved.

**Work:** mobile-first, authenticated own-project dashboard: grant/issued/remaining, manually sent/unsent active counts; add/edit/search/filter; duplicate warning; bounded CSV import from Excel-compatible CSV; report export; preview, copy link/message, recipient-specific `wa.me` handoff; manual sent confirmation. Clients cannot access Studio/design/content editing. Use existing dependencies/design conventions; dependency changes require separate approval.

**Acceptance:** keyboard/mobile usability and empty/error/loading states; isolation tests for every read/write/export; duplicate handling is advisory and scoped; CSV rejects malformed/oversized data, explains row errors, respects all-or-nothing quota, and exports formula-neutralized cells; phone absent from URLs/logs; WhatsApp handoff is manual and UI claims no delivery/read tracking; manual sent status is auditable and reversible only per approved policy; no guest token is included in bulk export.

## V26.5.3 Tokenized published invitation

**Prerequisites:** V26.5.1 authorization and V14/CSP integration test plan approved; stable host/site-key policy decided.

**Work:** issue unique cryptographic bearer token on registration, persist digest, serve stable `/g/{token}` route, resolve only active token/current published project revision, render through existing V14 engine/assets/audio runtime. Publish completed revision via protected admin operation. Keep local standalone HTML export intact but clearly non-tokenized/offline; never bundle guest records or private drafts.

**Acceptance:** correct name/project/revision for valid token; invalid/revoked/unpublished/generic cross-project responses; no phone/list/token leakage; name edits and project revisions preserve token URL; revocation blocks old link; forwarding is documented as usable until revocation; token path redacted from logs/referrers; CSP tests pass without weakening to unsafe policy; five designs, animation, native scroll, skip/replay, reduced motion, audio interaction and assets remain intact; no RSVP claim absent a verified backend.

## V26.5.4 Security and staging release validation

**Prerequisites:** all prior slices and policy decisions approved; no production data.

**Acceptance:** threat model and data-flow review; automated XSS/context-encoding, CSRF/session, authorization, tenant isolation, quota race, token entropy/lifecycle, CSV formula/size, privacy logging and public-artifact exclusion tests; staging DB effective-role/RLS evidence; browser/mobile render/audio/CSP checks; backup/restore and disable/rollback rehearsal; synthetic-data and retention cleanup; owner signs off operational support, incident response, access revocation and privacy policy. Passing staging is not public-launch authorization.

## Cross-slice guardrails

- Preserve V26.1–V26.4 visuals, workflows, local IndexedDB and standalone export; do not mutate immutable `reference/v16/` or generated `public/demo/studio-v14.html`.
- Keep Admin Studio local-only on loopback and outside `portfolio/`, Vercel output and public artifacts. Never serve repository root.
- Historical V25 source, migrations and reference artifacts are not rewritten. Any V25 data carry-over requires separate explicit approval and a verified mapping.
- No Midtrans, automatic WhatsApp delivery/read status, invented RSVP, public launch, or unapproved policy/dependency.
- Document exact commands/outcomes and blocked gates at each approved slice; static assertions are not runtime security evidence.