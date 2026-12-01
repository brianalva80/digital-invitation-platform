import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('magic-link login cannot self-enroll and has no caller redirect input', () => {
  const route = read('app/api/v26/auth/magic-link/route.ts');
  assert.ok(route.includes('shouldCreateUser: false'));
  assert.ok(route.includes('emailRedirectTo: new URL(\'/api/v26/auth/callback\', request.url)'));
  assert.ok(route.includes("request.headers.get('origin') !== new URL(request.url).origin"));
  assert.ok(!route.includes('signUp('));
});

test('callback accepts only Auth callback credentials and selects a fixed local route', () => {
  const route = read('app/api/v26/auth/callback/route.ts');
  assert.ok(route.includes('exchangeCodeForSession(code)'));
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
});

test('logout rejects foreign origins and expires the session cookie', () => {
  const route = read('app/api/v26/auth/logout/route.ts');
  const session = read('lib/v26-auth/session.ts');
  assert.ok(route.includes("request.headers.get('origin') !== new URL(request.url).origin"));
  assert.ok(session.includes("maxAge: 0"));
});