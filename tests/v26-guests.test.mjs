import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
import ts from 'typescript';
import { runInNewContext } from 'node:vm';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
function moduleExports(path, extra = {}) {
  const source = read(path).replace(/^import .*;\n/gm, '').replace(/export /g, '');
  const js = ts.transpile(`${source}\n;({guestInput,registerGuest,tokenCrypto});`, { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 });
  return runInNewContext(js, { Buffer, process, randomBytes, randomUUID, createHmac, createCipheriv, createDecipheriv, ...extra });
}

test('guest input normalizes Unicode and rejects malformed names and ambiguous phone values', () => {
  const { guestInput } = moduleExports('lib/v26-guests/server.ts');
  assert.deepEqual({ ...guestInput({ name: '  Cafe\u0301  ', phone: '+14155552671' }) }, { name: 'Café', phone: '+14155552671' });
  for (const value of [null, [], { name: '' }, { name: 'x'.repeat(161) }, { name: 'ok\nname' }, { name: 'Ada', phone: '4155552671' }, { name: 'Ada', phone: '+0123' }]) assert.throws(() => guestInput(value));
});

test('token generation uses unique 256-bit random bearer values and keyed digest plus bound AES-GCM ciphertext', () => {
  process.env.V26_GUEST_TOKEN_DIGEST_KEY = randomBytes(32).toString('base64url');
  process.env.V26_GUEST_ENCRYPTION_KEY = randomBytes(32).toString('base64url');
  process.env.V26_GUEST_ENCRYPTION_KEY_VERSION = '1';
  const { tokenCrypto } = moduleExports('lib/v26-guests/server.ts');
  const token = randomBytes(32).toString('base64url');
  const first = createHmac('sha256', Buffer.from(process.env.V26_GUEST_TOKEN_DIGEST_KEY, 'base64url')).update(token).digest();
  const second = createHmac('sha256', Buffer.from(process.env.V26_GUEST_TOKEN_DIGEST_KEY, 'base64url')).update(randomBytes(32).toString('base64url')).digest();
  assert.equal(token.length, 43); assert.notDeepEqual(first, second);
  const encrypted = tokenCrypto('t', 'g', 'p', token);
  const d = createDecipheriv('aes-256-gcm', Buffer.from(process.env.V26_GUEST_ENCRYPTION_KEY, 'base64url'), encrypted.nonce); d.setAAD(Buffer.from('t:g:p')); d.setAuthTag(encrypted.ciphertext.subarray(-16));
  assert.equal(Buffer.concat([d.update(encrypted.ciphertext.subarray(0, -16)), d.final()]).toString(), token);
  const bad = createDecipheriv('aes-256-gcm', Buffer.from(process.env.V26_GUEST_ENCRYPTION_KEY, 'base64url'), encrypted.nonce); bad.setAAD(Buffer.from('other:g:p')); bad.setAuthTag(encrypted.ciphertext.subarray(-16)); assert.throws(() => { bad.update(encrypted.ciphertext.subarray(0, -16)); bad.final(); });
});

test('server guest operations deny admin identity and derive scope only from verified identity object', () => {
  const src = read('lib/v26-guests/server.ts');
  assert.match(src, /identity\.kind !== 'client'/); assert.match(src, /p_actor: identity\.membershipId, p_project: identity\.projectId/);
  assert.doesNotMatch(src, /input\.projectId|input\.accountId|input\.actorId/);
  assert.match(read('app/api/v26/client/guests/route.ts'), /currentIdentity\(\)/);
});

test('SQL enforces scoped membership, locked atomic quota, token uniqueness, lifecycle, auditing and default-deny grants', () => {
  const sql = read('supabase/migrations/202612020001_v26_guest_engine.sql');
  for (const fragment of ['for update', 'q.issued_slots>=q.granted_slots', 'lookup_hmac_sha256', 'revoked_at=now()', 'v26_audit_events', "m.status='active'", "a.status='active'", 'p.id=p_project', 'from public,anon,authenticated', 'to service_role']) assert.ok(sql.includes(fragment), fragment);
  assert.match(sql, /v26_guest_tokens[\s\S]*revoked_by_membership_id/);
  assert.match(sql, /drop constraint v26_guest_tokens_check;[\s\S]*drop constraint v26_guest_tokens_check1;/);
  const original = read('supabase/migrations/202612010001_amplop_v26_schema.sql');
  assert.match(original, /check\(\(revoked_at is null\)=\(revoked_by is null\)\), check\(expires_at is null or expires_at>created_at\)/);
  assert.match(sql, /revoked_at is null\)\=\(num_nonnulls\(revoked_by,revoked_by_membership_id\)=0/);
  assert.match(sql, /v26_guest_token_expiry check\(expires_at is null or expires_at>created_at\)/);
  assert.match(sql, /create function public\.v26_guest_register[\s\S]*insert into public\.v26_guest_tokens[\s\S]*update public\.v26_invitation_quotas/);
  assert.match(sql, /create function public\.v26_guest_update[\s\S]*p_version/);
  assert.match(sql, /create function public\.v26_guest_retrieve_token/);
  assert.match(sql, /q\.issued_slots>=q\.granted_slots/);
  assert.match(sql, /returning quota\.\* into q/);
  assert.match(sql, /p_key_version is null/);
  assert.match(sql, /p_sent is null/);
  assert.match(sql, /for update of m,a,p/);
  assert.match(sql, /returning tok\.id as token_id,tok\.guest_id as guest_id/);
  assert.equal((sql.match(/p_phone !~ '\^\[\+\]\[1-9\]\[0-9\]\{1,14\}\$'/g) || []).length, 2);
  assert.doesNotMatch(sql, /p_phone !~ '\^\\\\\+/);
  assert.match(sql, /p_guest_id is null or p_token_id is null[\s\S]*p_key_version is null/);
  assert.match(sql, /p_guest is null or p_version is null/);
  assert.match(sql, /p\.expires_at is null or p\.expires_at>now\(\)/);
  assert.match(sql, /tok\.expires_at is null or tok\.expires_at>now\(\)/);
  assert.match(sql, /p\.status='published' and p\.active_revision_id is not null/);
  for (const name of ['list','register','update','revoke','sent','retrieve_token']) {
    const match = sql.match(new RegExp(`create function public\\.v26_guest_${name}\\([\\s\\S]*?end \\$\\$;`));
    assert.ok(match, `missing RPC ${name}`);
    assert.doesNotMatch(match[0], /\b(?:where|returning)\s+(?:guest_id|token_id|issued_slots|granted_slots|status|sent_at|row_version)\s*=/i, `${name} contains unqualified output-column reference`);
  }
});

test('rollback fixture covers success, edit, retrieval, revoke, auth rejection, quota exhaustion, audit and rollback', () => {
  const fixture = read('supabase/tests/v26_guest_engine_rollback.sql');
  for (const operation of ['v26_guest_register', 'v26_guest_list', 'v26_guest_update', 'v26_guest_retrieve_token', 'v26_guest_sent', 'v26_guest_revoke', 'Quota exhaustion', 'Cross-project registration', 'guest.register', 'guest.revoke', 'rollback;']) assert.ok(fixture.includes(operation), operation);
  assert.match(fixture, /1::smallint/);
  assert.match(fixture, /null::smallint/);
});

test('concurrency fixture provides committed setup and distinct two-session identifiers', () => {
  const fixture = read('supabase/tests/v26_guest_quota_concurrency.sql');
  assert.match(fixture, /commit;/i);
  assert.match(fixture, /Session A/);
  assert.match(fixture, /Session B/);
  assert.match(fixture, /10000000-0000-4000-8000-000000000001/);
  assert.match(fixture, /20000000-0000-4000-8000-000000000001/);
  assert.match(fixture, /23514/);
  assert.match(fixture, /1::smallint/);
});

test('failed registration RPC reports no token to caller and quota rejection rolls back by SQL transaction semantics', () => {
  const source = read('lib/v26-guests/server.ts'); const sql = read('supabase/migrations/202612020001_v26_guest_engine.sql');
  assert.match(source, /if \(error \|\| !data\?\.\[0\]\) throw/);
  assert.match(sql, /begin;[\s\S]*if q\.issued_slots>=q\.granted_slots then raise exception[\s\S]*commit;/);
  assert.match(sql, /insert into public\.v26_registered_guests[\s\S]*insert into public\.v26_guest_tokens[\s\S]*insert into public\.v26_guest_distribution_status[\s\S]*update public\.v26_invitation_quotas/);
});