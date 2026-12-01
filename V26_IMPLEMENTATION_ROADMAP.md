# V26.5 Implementation Roadmap

V26.5.1B is the current authorized local implementation slice. V26.5.1A migration `202612010001` was applied manually by the owner in isolated staging; reported validation is owner-observed, not agent-executed. Never apply it again. Do not apply the new migration, provision/configure services, send real email, access customer data, deploy, commit, or push. Stop before V26.5.1C.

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

## V26.5.1 Backend identity, schema and quota primitives (later composed milestone)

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