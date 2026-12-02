# V26 Guest Architecture

Status: V26.5.1A schema was applied manually in `amplop-s1-staging` per owner evidence. The owner reports the schema, privileges, rollback-only fixture, concurrency and cleanup checks succeeded; this is not agent-executed evidence. Batch 1B locally adds admin operation contracts and server routes in `202612030001_v26_admin_operations.sql`; this draft is unapplied and must be owner-reviewed. Do not reapply `202612010001`, access live credentials, send real email, configure services or deploy.

## Product and boundaries

AMPLOP remains admin-managed. The public portfolio has five approved designs and WhatsApp-only ordering. The owner retains the private loopback-only Admin Studio, IndexedDB drafts, V14 renderer, and standalone HTML export. A deployed client site contains only the completed invitation runtime and its public assets. Client dashboard, Admin Studio, drafts, guest lists, and phone numbers are separate protected surfaces and are never bundled into that site.

| Role | Allowed | Denied |
|---|---|---|
| Public visitor | Browse five designs; initiate WhatsApp order | Account, editing, client/guest data |
| Admin | Create/disable client access; bind published project; set/increase quota; manage/publish/revise invitation; revoke guests; inspect audit trail | Unlogged privileged changes |
| Client | Access own dashboard/project; add/import/edit guests and phone; search/filter; preview/copy/share individual link/message; manually mark sent | Other projects' data; wedding/design edits; quota increases; token administration beyond approved revoke workflow |
| Guest/bearer-link holder | Resolve one active token to its guest label and invitation | Identity assertion, guest list, phone numbers, editing, other guest records |

## Approved business policies

Orders are WhatsApp-only at `6285786755308`; clients authenticate by email magic link; a couple has at most two client accounts/members and one published site per order. Quota is flexible/admin-controlled, additional quota is audited/admin-only, and issued slots never recycle. Guest WhatsApp number is optional. Excel-compatible CSV is supported; uncommitted previews consume no quota. Issued-name corrections require admin approval. Send confirmation is manual. Expiration is admin-controlled and retention targets 30 days after expiration. Registration and token issuance are atomic in V26.5.1C.

## Components and flow

1. **Admin Studio (local/private):** authoring remains in IndexedDB. The owner exports a validated completed project through the existing standalone HTML path and separately publishes a version through a protected admin backend operation. Never expose Studio, backups, IndexedDB contents, or drafts in a public Vercel artifact.
2. **Client dashboard (protected Vercel app):** authenticated requests reach same-origin API routes. The server verifies the Supabase access token with Auth, obtains actor/project membership from trusted records, validates input, and executes narrowly granted database operations. Do not accept client-supplied actor IDs as authority.
3. **Supabase:** Auth provides client identity; relational records are project-scoped, RLS enabled, and denied by default. Prefer no direct browser table grants. Backend routes use server-only credentials and pass verified identity into narrowly scoped RPCs; RPCs independently check role/membership. Service-role keys never enter browser bundles, logs, URLs, or public variables.
4. **Published invitation site:** one stable site/origin per client project. `GET /g/{token}` is a server route (or equivalent Vercel function) that validates the token, checks active publication and revocation, resolves current guest name plus published revision, then composes a safe response using the existing static V14 output. It returns no list or phone data. Avoid client-side Supabase token lookup.

## Token and revision behavior

Generate 32 random bytes (256 bits) on the server and encode URL-safe without padding. Store a unique HMAC-SHA-256 lookup digest under a server-only digest key, plus authenticated encrypted token ciphertext so an authorized repeat-copy action can recover the existing URL. Use AES-256-GCM or equivalent AEAD with a separately managed server-only encryption key, unique per-encryption nonce, authentication tag, and key-version identifier. Bind ciphertext as authenticated additional data to token ID, guest ID and project ID; database foreign keys independently enforce guest/project binding. Never store plaintext bearer tokens. Keep digest and encryption keys separate, rotate by introducing new key versions and re-encrypting ciphertext through narrowly authorized server work while preserving the stable digest and URL; retain old decryption keys only for the approved migration window, then retire them. Token retrieval is a narrow authenticated server operation: verify active membership and project scope, audit actor/guest/time without logging token, decrypt only that row, and return it no-store; never include tokens in lists, bulk exports or public projections. The resolver maps the digest to exactly one guest/project. Apply `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and `X-Robots-Tag: noindex, nofollow`; these reduce leakage but do not prevent forwarding. Redact token paths from logs. Never put phone numbers in URLs.

Name edits change only the guest display name, not token identity. Content revisions update the current published snapshot behind the same project site; valid tokens continue working. Revocation disables the token immediately. A revoked/deleted recipient is not reactivated by editing. Replacement receives a newly registered guest and new token, and consumes another slot. Issued quota is lifetime allocation: deleting a guest, revoking a token, replacing a recipient, or marking a message sent does not decrement consumed slots. This prevents recycling/bypass; only an audited admin quota increase creates additional capacity. Treat name/phone duplicate warnings as advisory, not identity or authorization checks.

## Static HTML, rendering, audio, and CSP

The current V26.4 ZIP is an offline/static convenience artifact: it derives `?to=NAME` in browser code, has no server authorization or quota, and must not be described as secure distribution. Retain it as a completed historical V26.4 artifact, but do not use it for issued production links after tokenized publication is implemented.

For hosted invitations, preserve the exported V14 markup and its animation/audio runtime. Prefer a same-origin server route that validates `/g/{token}` and returns the completed HTML with only the already-supported guest context safely inserted into the canonical data before rendering, or serves a generic static shell that obtains the guest context from a same-origin, no-store endpoint before starting the existing runtime. Choose one in implementation after CSP and renderer tests; never interpolate raw names into executable JavaScript/HTML. Contextual encoding and strict schema validation are mandatory. Keep audio interaction constraints and reduced-motion behavior unchanged. Do not loosen CSP to permit arbitrary inline code, remote assets, or `unsafe-eval`; if the current export requires inline scripts/styles, use a per-response nonce/hash or retain an established tested CSP-compatible response strategy. Do not use an iframe sandbox change that breaks audio/user interaction. No token should be sent to third-party media/analytics via referrer.

Standalone `.html` export remains self-contained and useful offline, but cannot validate a server token and must not contain real guest lists/tokens/phones. Tokenized access requires HTTP(S) to the protected server boundary. No online RSVP is promised by this design.

## Proposed backend operations

### Batch 1B approved admin contract additions

Every admin endpoint calls `currentIdentity()` and requires a server-verified `admin` identity. The database RPC independently checks the active `v26_admin_identities` row. Client actor and project scope come only from the verified identity; browser role/account fields are ignored. RPCs are `SECURITY DEFINER`, use an empty search path and are executable only by `service_role`; underlying tables remain RLS/default-deny with direct grants revoked.

| Route | Contract |
|---|---|
| `GET /api/v26/admin/accounts` | Active admin only; list account/project status, template, grant/issued counts and non-closed member count. No email or guest PII. |
| `POST /api/v26/admin/accounts` | Validate email, explicit order reference/site key/template/quota. Provision an Auth user with email unconfirmed (no email sent), then atomically create account, project, membership, quota and audit event. Requires client to complete existing verified email magic-link process before sign-in. |
| `PATCH /api/v26/admin/accounts/{id}/status` | Admin-only activate/suspend/close; update access membership and project suspension/restoration atomically; append audit. |
| `PATCH /api/v26/admin/projects/{id}/quota` | Nonzero signed delta with reason; lock quota; enforce `0 <= issued <= granted <= 1,000,000`; positive grant also inserts immutable quota adjustment and audit event. Decrease is allowed only above issued count. |
| `GET /api/v26/admin/audit` | Bounded latest admin-generated events, no client-actor events. |
| `GET /api/v26/client/project` | Active client only; derive membership from verified identity; return own project/quota counts, no caller-selected project. |

`order_reference` and stable `site_key` are supplied explicitly by the admin: no generation, commercial numbering, domain or slug policy is defined. Five existing template keys are persisted on the project. Auth provisioning is intentionally unconfirmed and sends no email; email verification remains mandatory for magic-link access. Auth creation and database transaction cannot share a transaction: on RPC failure a newly created Auth user is deleted as compensation; if compensation fails, retry reuses the same email identity and the operator must reconcile an unassigned Auth identity. Project-creation RPC is idempotent for a repeated request UUID.

The existing project schema has no validated wedding-content schema, object storage contract, template adapter, draft revision model, preview renderer or publication payload contract. Therefore Batch 1B lists/selects a template and reports status, but does not persist content, preview or publish. Those controls require an approved canonical content model and existing V14 adapter integration; no fake persistence is used.

All routes are same-origin HTTPS and rate-limited. Require CSRF protection for cookie-based sessions; if using bearer sessions, validate issuer/audience/expiry server-side. Responses use bounded JSON, generic not-found errors for cross-tenant identifiers, and no-store for personal data.

| Endpoint | Authorization and behavior |
|---|---|
| `GET /api/client/project` | Authenticated active client; return only its project summary, quota and counts |
| `GET /api/client/guests?q=&status=` | Own project only; paginated bounded results; phone visible only to authorized client |
| `POST /api/client/guests` | Own project; validate guest/phone; atomic single-slot allocation and token creation |
| `POST /api/client/guests/import` | Own project; strict CSV schema/size/row limits; duplicate report; all-or-nothing quota reservation and inserts |
| `PATCH /api/client/guests/{id}` | Own project; optimistic version check; allowed name/phone changes; preserve token |
| `POST /api/client/guests/{id}/revoke` | Own project policy; revoke token without restoring quota; audit action |
| `POST /api/client/guests/{id}/sent` | Own project; explicitly set/clear manual status and timestamp; never imply delivery confirmation |
| `GET /api/client/guests/export` | Own project; bounded CSV with spreadsheet-formula neutralization; no token export by default |
| `GET /api/client/guests/{id}/preview` | Own project; return/redirect to that guest's token URL without exposing other records |
| `POST /api/admin/projects` | Admin only; create project/access binding and initial quota in audited transaction |
| `PATCH /api/admin/projects/{id}/quota` | Admin only; positive audited increase; no client-accessible equivalent or decrease below consumed slots |
| `POST /api/admin/projects/{id}/publish` | Admin only; validate/publish completed immutable revision and stable site mapping |
| `GET /g/{token}` | Public bearer resolution only; current active project revision and one guest context; no list/phone |

WhatsApp links are client-generated using a fixed `https://wa.me/` origin and validated digits; message text is URL-encoded. No provider API or automatic delivery/read tracking is implied.

## Authentication and isolation

Use Supabase Auth for client identity. V26.5.1B login is invite-only email magic-link (`shouldCreateUser: false`). Configure the Supabase Magic Link email template to use exactly `{{ .TokenHash }}` as the `token_hash` query value at `{{ .SiteURL }}/api/v26/auth/callback?token_hash={{ .TokenHash }}&type=email`; set Site URL and allowed redirect URLs to the configured `APP_ORIGIN` callback. Do not use `{{ .ConfirmationURL }}`, PKCE code exchange, or a caller-controlled return path. Email navigation is cross-site by design: the callback accepts only Supabase's single-use email token hash, verifies it server-side, and establishes a new session without trusting an existing cookie, Origin, Referer, or Fetch Metadata. It redirects only to fixed local role routes on `APP_ORIGIN`, and sends no-store/no-referrer headers to limit token leakage. Store access and refresh tokens in an AES-256-GCM encrypted, HttpOnly, SameSite=Lax cookie with a server-only 32-byte `V26_SESSION_ENCRYPTION_KEY`, fixed eight-hour absolute expiry and production HTTPS. Refresh rotated tokens server-side, persisting them through middleware/Route Handler response boundaries; concurrent refresh requests may race and cause Supabase to revoke a token family, so middleware serializes refreshes per process and deployments with multiple instances still need shared coordination before production. Revoke the current refresh session during logout, then clear the local cookie. Existing access JWTs may remain usable until their short JWT expiry because logout revokes refresh tokens, not already-issued access JWTs. Verify access tokens through Auth `getUser` and resolve identity through `v26_resolve_identity`. Unknown, suspended, conflicting-role, closed and ambiguous project identities fail closed. This local implementation is not live-auth runtime evidence; encryption key provisioning, Auth redirect allowlist, email delivery and provider behavior remain owner staging tasks.

Map the Auth user ID returned by verified `getUser(accessToken)` to a client membership/project; do not equate an Auth user ID to project ownership. Enforce project membership in route and database/RPC. RLS is enabled on every private table, policies default-deny, and browser roles receive no direct table grants. The additive `202612010002_v26_auth_identity.sql` function is `SECURITY DEFINER` with empty search path and qualified names; it accepts only a UUID obtained from server-verified Auth, returns minimal identity scope, and execution is revoked from PUBLIC/anon/authenticated/service_role then granted only to `service_role`. The server uses the existing service-role key only for this narrowly scoped identity RPC; it is never returned to the browser. The RPC's UUID is trusted only because the server verifies Auth first.

## Privacy and operations

Names, phone numbers, guest tokens, and send status are personal data. Collect only needed fields; restrict dashboard access; encrypt transport and rely on managed at-rest protection; define retention, deletion, export, support access, breach response, and client offboarding before launch. Avoid PII in logs/metrics/errors; never put phone/name into analytics, QR third-party services, or token URLs. CSV imports and exports are sensitive downloads; protect with authorization, no-store, formula neutralization, and short-lived responses. Audit actor, project, operation, affected IDs, timestamp, and safe before/after metadata; do not log full phone/token or message content.

## V25 compatibility

See `V26_GUEST_DATABASE_DESIGN.md`. Existing V25 guest tokens are 64-hex bearer values scoped to `amplop_weddings`, with guest seats, RSVP, check-in and paid publication assumptions. They are not suitable as the new quota ledger without a reviewed migration/identity mapping. Keep all six historical migrations and V25 behavior immutable. Do not expose existing service-role RPCs as a shortcut. V20 single-user workspace ownership and V21 paid-order dependency conflict with admin-managed client accounts and non-Midtrans ordering. Reuse only validated V14 content shape/rendering and compatible auth primitives after security review.

## Gate

V26.5.0 delivers this proposal only. Implementation and production readiness require separately authorized milestones, additive migrations, threat model, synthetic staging data, concurrent quota tests, RLS/RPC review, CSP/browser/audio/reduced-motion tests, deployment artifact inspection, backup/restore and rollback rehearsal, and explicit privacy/business-policy decisions.

V26.5.1A adds `supabase/migrations/202612010001_amplop_v26_schema.sql` and rollback-only fixture `supabase/tests/v26_schema_security.sql`. The migration only adds V26-prefixed objects; it never alters V25 tables. Rollback is by disabling future V26 routes/features; do not drop tables or issued-slot/audit history automatically. RPCs, authentication integration and token cryptographic services are deferred to separately authorized V26.5.1B/C work.