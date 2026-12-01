# AMPLOP V26 Scope

## Business Objectives
Transition AMPLOP V25 from self-service SaaS to an admin-managed digital wedding invitation service. Visitors discover five approved designs and place orders exclusively through WhatsApp at `6285786755308`. The business owner prepares and deploys each invitation. Clients receive a finished invitation and tools to personalize guest links, without access to design editing. Guests view their personalized invitation.

The transition preserves historical V25 functionality and artifacts; it does not authorize deleting them. Preserve the five original designs, their approved assets, animations and music, and the original V14 rendering engine. No pricing, validity, refund, upload, or commercial policy is established by this scope.

## User Permissions
| User | Allowed | Not allowed |
|---|---|---|
| Public visitor | Browse the five-design portfolio, open interactive demos, select a design, order via WhatsApp | Register, log in, edit invitations |
| Admin / business owner | Create isolated client projects; edit design, wedding details, photos, music, colors, and typography; save/reopen drafts; preview, revise, export, and deploy completed invitations | Expose private drafts or Admin Studio as public application features |
| Admin / business owner | Create client accounts/projects; manage access; set/increase quotas; publish/revise invitations; view audit events | Delegate quota changes to clients |
| Paying client | Access only their own dashboard; add/import/edit/search guests; associate phone numbers; generate stable token links/messages; share individually; manually confirm sent status | Edit design/content, increase quota, access another client or guest record |
| Invited guest | View the published invitation and supported guest-facing interactions using their opaque bearer token | Edit invitation content or view other guest records |

## Architecture
1. **Public Portfolio Website:** Five design portfolios, interactive demos, and WhatsApp-only ordering.
2. **Local Private Admin Studio:** Owner-operated project authoring and export. Keep editor code and private drafts out of public deployment artifacts.
3. **Protected Client Guest Dashboard:** Authenticated, project-scoped guest management and quota-limited distribution; all mutations verified by a server.
4. **Published Invitation Website:** Stable project site with server-validated `/g/{token}` guest context, isolated from client dashboard and private drafts.
5. **Backend boundary:** Supabase data/auth plus protected Vercel endpoints; service-role operations are server-only. These are planned, not provisioned by V26.5.0.

Keep these as clear product/security boundaries. Retain the five designs, V14 renderer, local IndexedDB Admin Studio and standalone HTML export. Preserve stable issued guest links across revisions. Do not deploy Admin Studio or private draft data. For token validation, use a same-origin server route that resolves the token to the current published revision and renders/embeds the existing static invitation without rewriting its engine, audio, or CSP. Standalone offline HTML remains an export mode, not an authenticated/token-protected publication. See `V26_GUEST_ARCHITECTURE.md` and `V26_GUEST_DATABASE_DESIGN.md`.

## Functional Requirements
- Support five distinct original designs: The Secret Letter, Cinematic Romance, The Wedding Editorial, The Enchanted Garden, and Our Story.
- Preserve V14 rendering, assets, animation behavior, and music interactions.
- Keep portfolio ordering exclusively on WhatsApp `6285786755308`.
- Admin-managed projects must be independent, with draft save/reopen, preview, revision, export, and completed-invitation deployment capability as later milestones deliver them.
- Client dashboard supports quota display, guest add/edit/search/filter, duplicate warnings, CSV import/export, individualized links/messages, WhatsApp handoff, preview, and manually confirmed sent status. It never reports automatic delivery/read tracking.
- A quota slot is consumed when a guest is first registered and is not restored by deletion, revocation, or replacement. Guest edits preserve token; replacements require a new slot unless an admin increases quota.
- Guests can view invitation details, photos, animations, and supported guest-facing interactions.
- Do not claim online RSVP works without an implemented and verified backend.
- Do not add customer authentication, Midtrans, a public invitation builder, a customer wedding planner, or Supabase for the initial release.

## Security Requirements
- Exclude editors and private drafts from public deployment artifacts. Hidden routes and `noindex` are not access control.
- Isolate all client projects and prevent cross-project reads or writes.
- Treat guest names and all external input as untrusted. Validate values and contextually encode output to prevent HTML/script injection.
- Resolve opaque random guest tokens server-side; reject unknown/revoked tokens and bind each token to exactly one guest and published project. Never place phone numbers in URLs or expose guest lists publicly.
- Enforce quotas atomically under concurrent and bulk requests; clients cannot call admin quota operations.
- Keep invitation URLs stable across revisions while ensuring revisions update the intended invitation only.
- Never commit real client data or credentials to the existing public repository. Use fictional test data.
- No deployment, production data change, service provisioning, or live payment is implied by this scope. Preview deployment requires its authorized roadmap milestone and owner approval.
- Do not present previews, public link secrecy, or `noindex` as privacy/access-control guarantees.

## Approved V26.5.1A Business Policies

- Orders are placed exclusively through WhatsApp `6285786755308`; this service is admin-managed.
- Client access uses email magic links, with a maximum of two client accounts/members per couple. Each order has one published invitation site/project.
- Invitation quotas are flexible and admin-controlled. Only audited admin operations can add quota; issued slots are lifetime allocations and cannot be recycled.
- Guest WhatsApp numbers are optional. Excel-compatible CSV import is supported; previewing an uncommitted CSV consumes no quota.
- Correcting an issued guest name requires admin approval. WhatsApp send status is manually confirmed by the client; no automatic delivery/read tracking is claimed.
- Invitation expiration is admin-controlled. The retention target is 30 days after expiration, subject to implementation and legal/privacy review.
- Guest registration and token issuance must be one atomic V26.5.1C operation.

## Milestone Acceptance Criteria
| Milestone | Acceptance criteria |
|---|---|
| **V26.1 Project Foundation** | Active branch `feature/v26-managed-invitation` and clean worktree verified before edits; update only `AGENTS.md`; create `V26_SCOPE.md` with objectives, permissions, architecture, functional and security requirements, milestone criteria, and roadmap; preserve compatible engineering/security and usage rules; no source, dependencies, migrations, reference assets, builds, installs, deployments, commits, or pushes changed/run. |
| **V26.2 Public Portfolio and WhatsApp Checkout** | COMPLETE: Public visitors can browse all five original designs, open interactive demos, select a design, and start an order using WhatsApp `6285786755308`; no registration, login, or editing is exposed; approved visual and interaction behavior remains intact. |
| **V26.3 Private Admin Studio** | Owner can create independent client projects, edit the required invitation fields/media/style, save and reopen drafts, preview, revise, and export; studio and draft data stay private/local and are excluded from public deployment artifacts. |
| **V26.4 Client Invitation Sharing Tool** | COMPLETE: Local sharing package and standalone HTML export are preserved as V26.4 artifacts; they are not quota-secured production distribution. |
| **V26.5.0 Architecture & Guest Management Foundation** | DOCUMENTATION ONLY: role/permission matrix, V25 compatibility review, proposed data model/endpoints/auth/RLS, quota/token lifecycle, static-render integration, migration/rollback, privacy, unresolved policies, and staged acceptance criteria documented. No code, migrations, services, configuration, builds, or deployments. |
| **V26.5.1A Database Schema & Security Foundation** | APPROVED LOCAL IMPLEMENTATION: one additive versioned V26 schema migration and rollback-only SQL security fixture; document approved policies, constraints, RLS/default-deny grants, encrypted token storage and deferred implementation; static checks only; do not apply migration or claim runtime RLS verification. |
| **V26.5.1B Identity and scoped server operations** | Requires separate approval: email magic-link integration, verified admin identity bootstrap, membership enforcement and narrowly granted server operations/RPCs. |
| **V26.5.1C Atomic guest registration and quota** | Requires separate approval: atomic registration/token issuance, quota reservation and CSV import transaction; previews consume no quota. |
| **V26.5.1 Backend and Schema** | Requires separate approval: staged additive schema/RLS/RPC implementation, server-verified auth, atomic quota and audit tests, migration rollback evidence; no customer data. |
| **V26.5.2 Guest Dashboard** | Requires separate approval: authenticated mobile-first client dashboard with all scoped guest management, import/export, sharing, and manual status workflows; no design/content editing or client quota mutation. |
| **V26.5.3 Tokenized Published Invitation** | Requires separate approval: opaque token resolution on server, current revision rendering through unchanged V14 engine, stable links, revocation, CSP/audio/rendering verification, and no public guest-list/phone exposure. |
| **V26.5.4 Security and Release Validation** | Requires separate approval: concurrency/isolation/auth/XSS/token/CSV/artifact tests, staging privacy and operational review; no public launch without separate authorization. |
| **V26.7 Vercel Preview Deployment** | With explicit owner approval, completed invitation output deploys to a protected Vercel preview; private studio/editor and drafts are absent; preview behavior, stable URLs, access boundaries, and deployment artifact contents are verified. No public production launch is implied. |
| **V26.8 Commercial Readiness** | Owner-approved commercial policies and operational/support/privacy terms are documented; rights and content handling, client delivery, deployment and rollback, security, and release gates are verified; no invented pricing, validity, refund, or upload policy is treated as approved. Any production launch remains separately authorized. |

## V26 Development Roadmap
1. V26.1–V26.4 completed foundation, portfolio, private studio, and local sharing/export (preserve).
2. V26.5.0 documentation foundation (complete).
3. V26.5.1A local schema/security foundation (authorized current slice; no database application).
4. V26.5.1B identity/server operations and V26.5.1C atomic registration (each requires separate approval).
5. V26.5.2 dashboard, V26.5.3 tokenized publication, V26.5.4 security/release validation (each requires separate approval).

V26.1–V26.5.0 are complete and must remain preserved. V26.5.1A authorizes its named local migration, fixture and documentation updates only. Keep the studio local-only, serve only `admin-studio/` on 127.0.0.1, and exclude it from all public artifacts. Its current static sharing package is an interim local artifact and must not be represented as quota-controlled or private. Do not apply the migration, provision services, deploy, commit, push, or implement application/RPC/auth behavior. Stop after V26.5.1A.