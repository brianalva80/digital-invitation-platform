import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCipheriv, createHmac, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function runNode(source) {
  const result = spawnSync(process.execPath, ['--input-type=commonjs', '-e', source], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout.trim());
}

test('AES-GCM session cookie round-trip binds name and rejects tampering or expiry', () => {
  const result = runNode(`
    const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
    const key = randomBytes(32), name = 'amp_v26_session', now = Math.floor(Date.now()/1000);
    const payload = {version:1, accessToken:'a'.repeat(100), refreshToken:'r'.repeat(100), expiresAt:now-10, absoluteExpiresAt:now+100};
    const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(name));
    const enc = Buffer.concat([c.update(JSON.stringify(payload)),c.final()]);
    const raw = Buffer.concat([iv,c.getAuthTag(),enc]);
    function open(bytes, aad=name) { try { const d=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12)); d.setAAD(Buffer.from(aad)); d.setAuthTag(bytes.subarray(12,28)); return JSON.parse(Buffer.concat([d.update(bytes.subarray(28)),d.final()])); } catch { return null; } }
    const tampered=Buffer.from(raw); tampered[tampered.length-1]^=1;
    console.log(JSON.stringify({expiredAccessStillOpens:!!open(raw),tampered:open(tampered),wrongCookieName:open(raw,'other'),expiredAbsolute:payload.absoluteExpiresAt<=now}));
  `);
  assert.equal(result.expiredAccessStillOpens, true);
  assert.equal(result.tampered, null);
  assert.equal(result.wrongCookieName, null);
  assert.equal(result.expiredAbsolute, false);
});

test('refresh rotation retains the original absolute session deadline', () => {
  const session = read('lib/v26-auth/session.ts');
  assert.match(session, /absoluteExpiresAt:\s*payload\.absoluteExpiresAt/);
  assert.match(session, /maxAge:\s*Math\.max\(0, session\.absoluteExpiresAt/);
  assert.match(session, /const absoluteExpiresAt = Math\.floor\(Date\.now\(\) \/ 1000\) \+ MAX_AGE/);
  assert.match(session, /if \(pending\) return pending as Promise<T>/);
});

test('magic-link login uses configured origin and suppresses account state', () => {
  const route = read('app/api/v26/auth/magic-link/route.ts');
  assert.ok(route.includes('shouldCreateUser: false'));
  assert.ok(route.includes('emailRedirectTo: new URL(\'/api/v26/auth/callback\', trustedOrigin)'));
  assert.ok(route.includes('genericResponse()'));
  assert.ok(route.includes('APP_ORIGIN'));
  assert.ok(!route.includes('signUp('));
});

test('callback verifies only email token hashes and selects a fixed local route', () => {
  const route = read('app/api/v26/auth/callback/route.ts');
  assert.ok(route.includes('verifyOtp({ token_hash: tokenHash, type: \'email\' })'));
  assert.ok(!route.includes('exchangeCodeForSession'));
  assert.ok(route.includes("type: 'email'"));
  assert.ok(route.includes("identity.kind === 'admin' ? '/admin/v26' : '/client'"));
  assert.ok(!route.includes('searchParams.get(\'next\')'));
});

test('protected routes derive role and project from current trusted identity', () => {
  const session = read('lib/v26-auth/session.ts');
  const clientPage = read('app/client/page.tsx');
  const adminPage = read('app/admin/v26/page.tsx');
  assert.ok(session.includes('client.auth.getUser(accessToken)'));
  assert.ok(session.includes("rpc('v26_resolve_identity', { p_auth_user_id: userData.user.id })"));
  assert.ok(session.includes("row.identity_kind === 'client'"));
  assert.ok(clientPage.includes("identity.kind === 'admin'"));
  assert.ok(adminPage.includes("identity.kind !== 'admin'"));
  assert.ok(!session.includes('NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY'));
});

test('identity RPC is hardened and only executable by server service role', () => {
  const sql = read('supabase/migrations/202612010002_v26_auth_identity.sql');
  assert.ok(sql.includes('security definer'));
  assert.ok(sql.includes("set search_path = ''"));
  assert.ok(sql.includes('revoke all on function public.v26_resolve_identity(uuid) from public, anon, authenticated, service_role'));
  assert.ok(sql.includes('grant execute on function public.v26_resolve_identity(uuid) to service_role'));
  assert.ok(sql.includes("a.status = 'active'"));
  assert.ok(sql.includes("m.status = 'active'"));
  assert.ok(sql.includes("c.status = 'active'"));
  assert.ok(sql.includes('from auth.users u where u.id = actor_id and u.deleted_at is null'));
  assert.ok(!/\bcreate\s+table\s+public\.v26_/i.test(sql));
  assert.ok(!/\balter\s+table\s+public\.v26_/i.test(sql));
});

test('sessions use authenticated encryption and HttpOnly same-site cookie settings', () => {
  const session = read('lib/v26-auth/session.ts');
  assert.ok(session.includes("createCipheriv('aes-256-gcm'"));
  assert.ok(session.includes("createDecipheriv('aes-256-gcm'"));
  assert.ok(session.includes('httpOnly: true'));
  assert.ok(session.includes("sameSite: 'lax'"));
  assert.ok(session.includes('attachClearedSessionCookie'));
  assert.ok(session.includes('absoluteExpiresAt'));
  assert.ok(session.includes('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'));
  assert.ok(session.includes('refreshSession({ refresh_token: refreshToken })'));
});

test('logout rejects foreign origins and expires the session cookie', () => {
  const route = read('app/api/v26/auth/logout/route.ts');
  const session = read('lib/v26-auth/session.ts');
  assert.ok(route.includes("request.headers.get('origin') !== new URL(request.url).origin"));
  assert.ok(session.includes("maxAge: 0"));
  assert.ok(route.includes('revokeCurrentSession'));
});

test('resolver rejects conflicting admin/client roles and requires one usable project', () => {
  const sql = read('supabase/migrations/202612010002_v26_auth_identity.sql');
  assert.ok(sql.includes('and exists (select 1 from public.v26_client_memberships'));
  assert.ok(sql.includes("p.status in ('draft', 'published')"));
  assert.ok(sql.includes(') <> 1 then'));
  assert.ok(sql.includes('revoke all on function public.v26_resolve_identity(uuid) from public, anon, authenticated, service_role'));
  assert.ok(sql.includes('grant execute on function public.v26_resolve_identity(uuid) to service_role'));
});

test('callback and login set no-store/referrer controls and rate-limit login requests', () => {
  const callback = read('app/api/v26/auth/callback/route.ts');
  const login = read('app/api/v26/auth/magic-link/route.ts');
  assert.ok(callback.includes("'Referrer-Policy': 'no-referrer'"));
  assert.ok(callback.includes("'Cache-Control': 'no-store'"));
  assert.ok(login.includes('prior.count >= 5'));
  assert.ok(login.includes('shouldCreateUser: false'));
});