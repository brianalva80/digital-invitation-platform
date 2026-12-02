import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('admin RPC migration enforces trusted admin checks, atomic account provisioning and retry key', () => {
  const sql = read('supabase/migrations/202612030001_v26_admin_operations.sql');
  for (const fragment of ['security definer set search_path', 'v26_admin_identities where id=p_actor and status=\'active\'', 'p_request', 'v26_admin_create_request_idx', 'v26_admin_quota_adjustments', 'for update', 'q.granted_slots+p_delta<q.issued_slots', 'v26_client_project_summary', 'v26_audit_events']) assert.ok(sql.includes(fragment), fragment);
  assert.match(sql, /revoke all on function[\s\S]*from public,anon,authenticated/);
  assert.match(sql, /grant execute on function[\s\S]*to service_role/);
});

test('admin routes verify identity and dashboard uses backend operations', () => {
  for (const path of ['app/api/v26/admin/accounts/route.ts', 'app/api/v26/admin/accounts/[id]/status/route.ts', 'app/api/v26/admin/projects/[id]/quota/route.ts', 'app/api/v26/admin/audit/route.ts']) {
    const route = read(path);
    assert.ok(route.includes('currentIdentity()'), path);
    assert.ok(route.includes("identity.kind !== 'admin'"), path);
  }
  const ui = read('components/v26-admin/dashboard.tsx');
  for (const term of ['/api/v26/admin/accounts', '/api/v26/admin/audit', '/quota`,{method:', 'emailVerificationRequired', 'secret-letter', 'suspended']) assert.ok(read('lib/v26-admin/server.ts').includes(term) || ui.includes(term), term);
  assert.ok(!ui.includes('localStorage') && !ui.includes('indexedDB'));
});

test('client quota summary is authenticated and scoped by server membership', () => {
  const route = read('app/api/v26/client/project/route.ts');
  const rpc = read('supabase/migrations/202612030001_v26_admin_operations.sql');
  assert.ok(route.includes("identity.kind !== 'client'"));
  assert.ok(route.includes('getClientProject(identity)'));
  assert.ok(rpc.includes('v26_client_memberships m'));
  assert.ok(rpc.includes('q.granted_slots-q.issued_slots'));
  assert.ok(read('components/v26-guests/dashboard.tsx').includes('/api/v26/client/project'));
});

test('staging fixture is rollback-only and runbook distinguishes real database execution', () => {
  assert.match(read('supabase/tests/v26_admin_operations_rollback.sql'), /rollback;\s*$/i);
  const runbook = read('V26_BATCH_1B_STAGING_RUNBOOK.md');
  assert.ok(runbook.includes('unapplied draft'));
  assert.ok(runbook.includes('local source tests, mocked Auth/Postgres tests, and actual PostgreSQL/staging execution'));
});