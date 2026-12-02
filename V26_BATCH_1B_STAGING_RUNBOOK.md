# AMPLOP V26 Batch 1B staging runbook

The Batch 1B SQL is an unapplied draft. Never run it against production. The owner must review the migration and use an isolated staging project only. Do not reapply `202612010001_amplop_v26_schema.sql`; Batch 1B assumes its eleven tables and prior identity/guest RPC migrations are already present. No credentials or live email are needed for local tests.

## Owner execution

1. Confirm the Supabase project identity and that prior approved migrations, including `202612010002` and the owner-approved guest migration, match the intended staging schema. Batch 1B requires one disposable active `v26_admin_identities` row and no conflicting unique request index/column additions.
2. Review `supabase/migrations/202612030001_v26_admin_operations.sql`, especially status restoration, template identifiers, Auth compensation behavior, quota decreases, and privilege grants. Execute manually once in SQL Editor or through the owner's approved migration process. Do not let the application auto-apply it.
3. Create only synthetic Auth/admin fixture identities in the isolated staging project. The app's client onboarding creates Auth users unconfirmed and sends no email.
4. Run `supabase/tests/v26_admin_operations_rollback.sql` with a disposable active admin identity. It must end in `ROLLBACK` and raise no exception. Confirm account/project/quota/membership/audit counts are unchanged after execution.
5. Verify effective function grants: all six Batch 1B functions are executable by `service_role` only, with `SECURITY DEFINER` and empty `search_path`. Confirm all V26 tables still have RLS enabled and no direct `anon`, `authenticated`, or `service_role` table grants.
6. Exercise synthetic authorized admin and client routes: unauthorized role denial; successful onboarding and repeated retry; unconfirmed email cannot complete login; active membership/project binding; suspend blocks dashboard/guest operations; reactivation restores eligible draft/published project; quota increase and valid decrease are audited; decrease below issued count fails; client summary contains only its own scope; cross-client identifiers produce generic unavailable failures.
7. Inject a database RPC failure after Auth creation in a disposable test environment and verify compensation. If deletion fails, verify retry reuses that same email identity without duplicate Auth users. Do not use customer identities.

## Evidence recording

Record the exact migration hash, staging project identifier (non-secret), SQL execution outcome, rollback fixture outcome, catalog/grant/RLS queries, route test environment, and cleanup result. Distinguish local source tests, mocked Auth/Postgres tests, and actual PostgreSQL/staging execution. No staging gate is passed by this repository's local tests alone. Rollback means disabling routes/features; retain quota and audit history and do not drop the additive schema.