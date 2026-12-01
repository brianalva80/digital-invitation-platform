# V26 Guest Database Design

Status: proposed logical schema only. No SQL is approved or applied. Historical `supabase/migrations/` files are immutable.

## Existing V25 structures and compatibility

| V25 structure | Current purpose | Assessment for V26 |
|---|---|---|
| `amplop_weddings` | One row per Auth user (`owner_id unique`) | Incompatible as client-account/project ownership: assumes self-service owner and one workspace per user. Do not alter; new membership mapping required. |
| `amplop_drafts` | One JSON draft per wedding, revisioned | Private draft/editor state, not published invitation. Keep out of client/public reads and deployment. Can inform validated content adapter only. |
| `amplop_orders` | One order per wedding, Midtrans state/amount | Payment entitlement conflicts with WhatsApp ordering and admin-managed quota. Do not use as quota or gate; do not integrate Midtrans. |
| `amplop_publications`, `amplop_publication_versions` | Slug publication and revision snapshots | Potential content/version concept, but tied to wedding/paid publication and generic slug assumptions. Reuse only after exact constraint/policy review; prefer explicit new project binding/revision model. |
| `amplop_guests` | Name, 64-hex token, seats, check code, wedding ID | Existing bearer-token precedent only. V22 hard-caps active rows at 500 and accepts delete/rotate; no durable quota ledger; token returned in list RPC. Incompatible with non-recycling quota, project/client ownership, and minimal token exposure. |
| `amplop_rsvps`, event/check-in tables | RSVP, PIN, QR, staff/event workflows | Not required for initial guest distribution; do not imply these work for new V26 flow or couple distribution status to them. |
| `amplop_plans` | Self-service wedding planning | Out of scope; do not connect to dashboard. |

V25 migrations 001–006 are append-only historical artifacts and must not be edited/deleted. V25 V20 ownership and V21 payment flow are incompatible; V22 guest CRUD does provide useful security patterns (RLS on, no table grants, server-only RPC, workspace lock) but its policy semantics and deletion model must not be copied as-is. Before implementation, inspect the complete V21/V22 publication/order definitions and effective deployed schema; source migration text is not evidence of deployed state.

## Proposed entities

Use UUID primary keys, UTC timestamps, foreign keys, bounded columns, explicit status checks, indexes on foreign keys, and RLS default deny. Exact physical names and migration are implementation-stage decisions.

| Entity | Key fields and constraints |
|---|---|
| `client_accounts` | `id`; status (`active`,`suspended`,`closed`); created/updated timestamps; no authentication secret |
| `client_memberships` | `account_id`, `auth_user_id`, role (`client`); unique active mapping; unique `(account_id,auth_user_id)`; supports account recovery/team policy without ownership assumptions |
| `invitation_projects` | `id`, `account_id`, stable `site_key`, status, active published revision ID, timestamps; unique site mapping; one current project binding per client according to final business policy |
| `published_invitation_revisions` | `id`, `project_id`, monotonic revision, validated content snapshot or storage object key, content hash, publish actor/time, status; immutable after publish; unique `(project_id,revision)` |
| `invitation_quotas` | `project_id` primary/unique, `granted_slots` nonnegative, `issued_slots` nonnegative, version/updated time; check `issued_slots <= granted_slots`; admin changes only through RPC |
| `registered_guests` | `id`, `project_id`, normalized/display name, optional normalized phone (encrypted/managed as permitted), status (`active`,`revoked`,`deleted`), `slot_issued_at`, created/updated, row version; no FK cascade from project/account that erases audit/quota history |
| `guest_tokens` | `id`, `guest_id` unique, `project_id`, unique token digest, `created_at`, optional `revoked_at`, `revoked_by`; immutable binding; never store plaintext token after response; no token in ordinary guest list projection |
| `guest_distribution_status` | `guest_id` primary/unique, manual status (`unsent`,`sent`), `sent_at`, `sent_by`, version; user action only, no automated provider claims |
| `admin_quota_adjustments` | `id`, project, admin actor, positive delta, previous/new grant, reason, timestamp; immutable append-only; no client insert/update/delete |
| `audit_events` | `id`, actor, role, project/account, action, entity IDs, timestamp, request/correlation ID, redacted metadata; prohibit token, full phone, raw CSV and message-body logging |

Relationships: account 1:N memberships and projects; project 1:N published revisions and guests, 1:1 quota; guest 1:1 token and distribution state; project 1:N quota adjustments and audit events. A project is not a draft. Account suspension disables dashboard mutations; project unpublishing/token revocation behavior must be explicit and independently reversible. Preserve quota/adjustment/audit records on guest delete/offboarding.

## Quota invariant and transactions

`issued_slots` is a monotonic count of every successfully registered guest slot, including subsequently revoked/deleted records. Available capacity is `granted_slots - issued_slots`, never `granted_slots - active_guest_count`. This deliberately means recipient replacement consumes new capacity and prevents repeated deletion/recycling bypass. Only admin-approved increases raise `granted_slots`; never lower grant below issued count. No automatic release on send, edit, duplicate resolution, token rotation/revocation, or project revision.

For a single add or import, call one server-only database function in a transaction: verify active project membership/account and quota row; lock project/quota row (`FOR UPDATE`) in a consistent order; validate bounded rows and duplicates; reject entire batch if `issued_slots + row_count > granted_slots`; insert all guests, random tokens/digests and unsent rows; increment `issued_slots` by exact inserted count; append audit event; commit. On any validation/insert failure, rollback all. Enforce unique token digest and project-scoped guest IDs. Idempotency key/request fingerprint prevents retried network requests creating duplicates. A serializable transaction or row lock is required; UI pre-checks are advisory only. Concurrency tests must demonstrate that simultaneous requests cannot oversubscribe.

Edits lock/version-check the guest but do not change quota or token. Revocation updates token status and audit only. Deletion is preferably a soft state with PII scrubbed under approved retention rules, retaining slot history and non-identifying audit; replacement is a new guest. No hard-delete cascade may erase the quota ledger. Additional quota requires positive admin-only adjustment with reason and before/after grant in one transaction.

## RLS and privilege design

- Enable RLS on every private table; revoke default privileges from `anon`, `authenticated`, and broad `service_role` table access. Keep guest/token/phone tables inaccessible directly from browser roles.
- Authenticated client policy scopes reads to active membership AND project/account. If direct RLS access is not required, keep it denied and use server APIs/RPCs exclusively.
- Admin routes verify an explicit admin role from trusted server-side membership/claims, not user-controlled metadata. DB admin RPC checks actor against an admin registry and logs each mutation.
- Security-definer functions use fixed empty/search path, schema-qualified object names, input bounds, explicit actor/membership checks, least grants, generic unavailable errors, and no dynamic SQL. Revoke execution from PUBLIC/anon/authenticated; grant only required backend role.
- Public token resolution is a narrowly scoped backend operation that returns only current invitation content and that guest's safe display name; it must reject revoked/unpublished tokens and reveal no phone, IDs, list/count, or quota. Rate-limit and redact path logs at the HTTP edge.

## Endpoint-to-data mapping

See the route contract in `V26_GUEST_ARCHITECTURE.md`. List/search/count/export query only verified project scope. Add/import/revoke/manual-sent invoke scoped server functions; guest edits preserve `guest_tokens`. Quota adjustments and publication are admin-only. Public `/g/{token}` computes the token digest server-side and resolves one active token binding. Total, active, revoked and remaining counts must have explicitly agreed semantics; recommended dashboard counters: quota grant, issued guest count, remaining lifetime slots, active recipients, manually sent active recipients, unsent active recipients.

## Token lifecycle and privacy

Generate 32 random bytes from a CSPRNG, base64url encode; store HMAC digest using a server-only key and compare after format validation. Token is issued once to the authorized dashboard response so link can be copied; do not put raw tokens into guest list exports, audit events, telemetry, or ordinary DB reads. On lost link without compromise, the client may copy the existing token through a narrowly scoped authorized action; rotation/revoke invalidates old link and consumes no new slot because it remains the same guest allocation. Recipient replacement is a new guest/slot. Token proves possession only; forwarding remains usable until revocation.

Names and phone are personal data; minimize access, retention and logging. Normalize phones server-side to agreed E.164 country policy; do not infer country if policy is unknown. Duplicate checks are advisory and should compare normalized names/phones within one project without exposing cross-project data. CSV import must enforce encoding, header/column/row/byte limits, invalid-row feedback, formula-safe exports and all-or-nothing quota. Protect exports with auth/no-store and avoid logging content.

## Additive migration and rollback

1. Before implementation, inventory deployed staging schema, grants, RLS, functions, auth mappings and data retention; source migrations are historical design evidence only.
2. Add new versioned tables/functions in a new migration; no edits to V20–V25 SQL. Start with RLS and revoked grants, then narrowly grant functions. Use synthetic data in isolated staging.
3. Do not automatically map V25 `amplop_weddings.owner_id`, paid `amplop_orders`, existing guests/tokens, RSVPs, or publication slugs to new clients/projects. Build an explicit, reviewed one-time mapping only if owner approves data carry-over; otherwise leave V25 isolated.
4. Roll forward-compatible code/schema first. For rollback, disable new routes and return to prior app; do not drop new data/tables automatically. Preserve issued-slot and audit data. Any schema rollback/drop requires a separate approved retention/data-loss review.
5. Validate grants/RLS as actual roles and concurrent database transactions in staging. SQL text fixtures alone do not prove runtime security.

## Decisions still required

Account cardinality/team access; client identity enrollment and MFA/recovery; exact one-project/site cardinality and publication lifecycle; phone country/normalization and encryption/key ownership; data retention/deletion/legal basis; whether admin can revoke or reassign clients; guest status deletion visibility; CSV format/limits; maximum quota/import limits; duplicate policy; lost-token rotation UX; domain/site naming; whether/how any RSVP backend is later authorized. Defaults in this design are deliberately conservative and are not commercial or legal policy.