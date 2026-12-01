# AMPLOP — active project instructions (V26)

## Current scope and precedence
AMPLOP is an admin-managed digital wedding invitation service, not self-service SaaS. V26.5.1B authorizes local invite-only email magic-link authentication, verified server-side admin/client identity and membership checks, protected authentication routes, and a narrowly scoped additive SQL migration as recorded in `V26_SCOPE.md`. Migration `202612010001_amplop_v26_schema.sql` was applied manually by the owner in isolated `amplop-s1-staging`; never apply or duplicate it. The owner-reported staging schema, privilege, rollback fixture, concurrency, and cleanup results are recorded as owner-observed, not agent-executed evidence. Do not access credentials or database tools, apply migrations, configure external services, send real emails, access customer data, deploy, commit, or push. V26.5.1C and later milestones remain unauthorized. Preserve completed V26.1–V26.5.1A work and historical V25 source, dependencies, migrations, and artifacts. Preserve the five approved designs, assets, animations, music, IndexedDB storage, standalone export, and original V14 rendering engine. Keep `reference/v16/` immutable and do not edit generated `public/demo/studio-v14.html`; reuse existing engine/assets in independent `admin-studio/`. Read `reference/v16/AGENTS.md` for compatible security and testing guardrails. Follow `V26_SCOPE.md` and the V26.5 architecture/design documents for planning.

## Product boundaries
- Public visitors browse five invitation portfolios, open interactive demos, select a design, and order only through WhatsApp `6285786755308`. They have no registration, login, or editing capability.
- The business owner uses a private, local Admin Studio to create independent client projects, edit invitation content, save/reopen drafts, preview, revise, export, and deploy completed invitations to Vercel. Admin Studio and private drafts must not enter public deployment artifacts.
- The admin creates client accounts, controls invitation quotas, publishes/revises invitations, and manages client access. Admin-only quota changes are audited.
- Clients access only their own guest dashboard, manage guest names and associated phone numbers, and distribute unique personalized links. They cannot edit wedding content/design or increase quota.
- Each issued guest has a random opaque token bound to one guest and one published project. Guest links are bearer links, not identity verification; only the token's guest context is returned publicly.
- Do not promise automatic delivery/read tracking or online RSVP without verified backend integration. WhatsApp sharing is client-initiated and sent status is manual.
- No public invitation builder, customer wedding planner, or Midtrans integration. Supabase/Vercel backend integration is planned, not implemented or provisioned by V26.5.0.
- Approved V26.5.1A policies: client sign-in by email magic link; at most two client accounts/members per couple; one published invitation site per order; admin-controlled flexible quota; optional guest WhatsApp number; Excel-compatible CSV import; admin approval required for issued guest-name corrections; issued slots are never recycled; additional quota is admin-only and audited; WhatsApp sending confirmation is manual; expiration is admin-controlled with a 30-day post-expiration retention target. Guest registration and token issuance are one atomic V26.5.1C operation; uncommitted CSV previews consume no quota.

## Usage Optimization Protocol (owner supplied)
- Prioritize minimal token consumption without compromising quality.
- Reuse existing components, utilities, and design systems.
- Do not rewrite working code unnecessarily.
- Inspect only files relevant to the assigned task.
- Avoid unnecessary repository-wide analysis.
- Do not introduce new dependencies unless required.
- Preserve existing functionality and approved designs.
- Batch related changes into a single implementation.
- Run relevant targeted tests before full regression testing.
- Avoid unnecessary subagents and repeated tool calls.
- Keep progress reports and final summaries concise.
- Stop when all agreed acceptance criteria are satisfied.
- Do not expand the project scope without approval.

## Engineering and security rules
- Treat every client project as isolated. Guest names and all other external input are untrusted: validate and contextually encode values; prevent HTML/script injection; construct personalized URLs with safe URL encoding. Do not allow arbitrary user HTML, CSS, or unsafe URLs.
- Enforce guest quotas in an atomic server/database transaction. Issued slots are not freed by delete, revocation, or recipient replacement; only an explicit audited admin quota increase changes capacity.
- Keep service-role credentials server-only. Authenticate clients server-side and apply least privilege/RLS; public guest resolution must not expose lists, phone numbers, or other guest records.
- Preserve stable invitation URLs across content revisions. Do not treat hidden routes or `noindex` as access control. Keep editors and private drafts out of public deployment artifacts; use a protected local/private boundary for Admin Studio.
- Keep V14 as the immutable visual/rendering reference. Preserve the five distinct designs and their approved assets, signature animations, native scrolling, skip/replay, reduced-motion behavior, music interaction constraints, and per-template customization when relevant to an authorized task.
- Use existing project scripts and dependencies; avoid dependency or lockfile changes unless specifically required and authorized. Do not apply SQL drafts automatically. Do not expose credentials in browser bundles, logs, `NEXT_PUBLIC` variables, or committed files.
- Use fictional data in prototypes and tests. Never commit real client data or credentials to the existing public repository. Do not provision services, deploy publicly, change production data, run real payments, or consume Codex/Work without explicit owner approval. Vercel preview deployment belongs to its separately authorized roadmap milestone.
- Preview is not an access-control boundary. Noindex is not authentication or privacy. Do not imply backend-dependent features, including online RSVP, work without verified backend implementation.
- Targeted tests first; report actual command outcomes and blocked gates. Do not count historical QA as current runtime evidence or claim production readiness without release evidence. Browser/full regression, native storage, Safari, physical-device testing, and Lighthouse require appropriate runtime/staging authorization.
- Preserve user changes. Make small, reversible patches. Never force-push, reset, or clean. Stop on conflicting requirements, destructive migration, unknown entitlement rules, or inaccessible repositories; report the concrete blocker.

## Milestone control
Follow `V26_SCOPE.md` as the roadmap and acceptance record. V26.5.1A.3 owner-run staging checks are complete per supplied owner evidence; these are not agent-executed tests. Do not rerun or reapply migration `202612010001_amplop_v26_schema.sql`. Current authorized implementation is V26.5.1B only. Keep RLS/default-deny direct table access; verify Auth users server-side and derive role/account/project solely from trusted V26 records. Do not send real email, access credentials/customer data, apply SQL, configure services, or deploy. Any additive migration is prepared for later owner manual review/execution in staging, and must be tested only after owner execution. V26.5.1C and subsequent milestones require separate approval. Keep Admin Studio local-only, bound to 127.0.0.1, and outside all public artifacts, including `portfolio/`. Never serve the repository root. Keep demos fictional; exported invitations must not claim RSVP works.