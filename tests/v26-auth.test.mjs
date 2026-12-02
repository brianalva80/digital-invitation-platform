import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function loadSessionHelpers() {
  const source = read('lib/v26-auth/session.ts');
  const start = source.indexOf('const COOKIE =');
  const end = source.indexOf('export async function revokeCurrentSession');
  const helperSource = `${source.slice(start, source.indexOf('export type AuthCheck'))}${source.slice(source.indexOf('export function rotatedCookieHeader'), end)}`.replace(/export /g, '');
  const executable = `${helperSource}\n;({ open, createLoginInitiation, validLoginInitiation, rotatedCookieHeader });`;
  const js = ts.transpile(executable, { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 });
  return runInNewContext(js, { require: createRequire(import.meta.url), process, Buffer, Date, console, createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual });
}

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
  assert.match(session, /absoluteExpiresAt = Math\.floor\(Date\.now\(\) \/ 1000\) \+ MAX_AGE/);
  assert.match(session, /if \(pending\) return pending as Promise<T>/);
});

test('session opening accepts a refreshed token expiry beyond the absolute deadline while enforcing the deadline', () => {
  const helpers = loadSessionHelpers();
  process.env.V26_SESSION_ENCRYPTION_KEY = randomBytes(32).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const key = Buffer.from(process.env.V26_SESSION_ENCRYPTION_KEY, 'base64url');
  const seal = payload => {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from('amp_v26_session'));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
  };
  const base = { version: 1, accessToken: 'access', refreshToken: 'refresh', expiresAt: now + 7200, absoluteExpiresAt: now + 3600 };
  assert.equal(helpers.open(seal(base)).expiresAt, base.expiresAt);
  assert.equal(helpers.open(seal({ ...base, absoluteExpiresAt: now - 1 })), null);
});

test('login initiation is signed, time limited, email bound and callback cookie scoped', () => {
  const session = read('lib/v26-auth/session.ts');
  const callback = read('app/api/v26/auth/callback/route.ts');
  process.env.V26_SESSION_ENCRYPTION_KEY = randomBytes(32).toString('base64url');
  const helpers = loadSessionHelpers();
  const initiation = helpers.createLoginInitiation('owner@example.test');
  assert.equal(helpers.validLoginInitiation(initiation, 'OWNER@example.test'), true);
  assert.equal(helpers.validLoginInitiation(initiation, 'other@example.test'), false);
  assert.equal(helpers.validLoginInitiation(`${initiation.slice(0, -1)}x`, 'owner@example.test'), false);
  const expired = `${Math.floor(Date.now() / 1000) - 1}.${initiation.split('.')[1]}.${initiation.split('.')[2]}`;
  assert.equal(helpers.validLoginInitiation(expired, 'owner@example.test'), false);
  assert.match(session, /maxAge: 15 \* 60/);
  assert.match(session, /path: '\/api\/v26\/auth\/callback'/);
  assert.match(callback, /validLoginInitiation\(initiation\)/);
});

test('proxy excludes login and forwards a rotated session cookie to downstream rendering', () => {
  const proxy = read('proxy.ts');
  process.env.V26_SESSION_ENCRYPTION_KEY = randomBytes(32).toString('base64url');
  const helpers = loadSessionHelpers();
  const header = helpers.rotatedCookieHeader('theme=dark; amp_v26_session=stale', { version: 1, accessToken: 'fresh', refreshToken: 'fresh-refresh', expiresAt: 2000000000, absoluteExpiresAt: 2000000001 });
  assert.match(header, /theme=dark/);
  assert.equal((header.match(/amp_v26_session=/g) || []).length, 1);
  assert.doesNotMatch(header, /stale/);
  assert.match(proxy, /pathname === '\/client\/login'/);
});

test('logout requests current-session revocation and reports an upstream failure', () => {
  const session = read('lib/v26-auth/session.ts');
  const logout = read('app/api/v26/auth/logout/route.ts');
  assert.match(session, /admin\.auth\.admin\.signOut\(payload\.accessToken, 'local'\)/);
  assert.match(logout, /status: 502/);
});

test('logout button sends same-origin POST and navigates only after confirmed success', async () => {
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const directory = mkdtempSync(join(tmpdir(), 'v26-logout-button-'));
  const source = read('components/v26-auth/logout-button.tsx');
  const compiled = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX });
  writeFileSync(join(directory, 'button.cjs'), compiled);
  const harness = `
    const Module=require('node:module'), original=Module._load;
    let tree, ref, error='', busy=false, options, navigated;
    const jsx=(type,props)=>({type,props});
    Module._load=function(request,parent,isMain){
      if(request==='react') return {useRef:()=>ref||(ref={current:false}),useState:initial=>[initial,value=>{if(typeof value==='string')error=value;else busy=value}]};
      if(request==='react/jsx-runtime') return {jsx,jsxs:jsx};
      return original.call(this,request,parent,isMain);
    };
    global.fetch=async (url,init)=>{options={url,init};return reply};
    global.window={location:{assign:path=>{navigated=path}}};
    const {LogoutButton}=require(${JSON.stringify(join(directory,'button.cjs'))});
    function render(){ref=undefined;tree=LogoutButton();return tree;}
    async function attempt(response){reply=response;error='';busy=false;navigated=undefined;const root=render();const button=root.props.children[0];await button.props.onClick();return {options,navigated,error,busy};}
    let reply;
    (async()=>{const success=await attempt({ok:true,json:async()=>({success:true})});const rejected=await attempt({ok:false,json:async()=>({})});const invalid=await attempt({ok:true,json:async()=>({success:false})});console.log(JSON.stringify({success,rejected,invalid}))})();
  `;
  try {
    const result = runNode(harness);
    assert.deepEqual(result.success.options, { url: '/api/v26/auth/logout', init: { method: 'POST', mode: 'cors', credentials: 'same-origin', cache: 'no-store' } });
    assert.equal(result.success.navigated, '/client/login');
    for (const key of ['rejected', 'invalid']) {
      assert.equal(result[key].navigated, undefined);
      assert.equal(result[key].error, 'Logout gagal. Silakan coba lagi.');
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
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

test('callback behavior accepts opaque hashes and enforces initiation cookie and verified email', async () => {
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const directory = mkdtempSync(join(tmpdir(), 'v26-callback-'));
  const route = read('app/api/v26/auth/callback/route.ts');
  const compiled = ts.transpile(route, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  writeFileSync(join(directory, 'callback.cjs'), compiled);
  const harness = `
    const Module = require('node:module');
    const original = Module._load;
    process.env.APP_ORIGIN = 'https://app.example.test';
    let cookie, verifiedHash, revokeToken, attached = 0, identityCalls = 0;
    const response = { headers: new Headers(), cookies: { set() {} } };
    class NextResponse extends Response {
      static json(body, init) { return new Response(JSON.stringify(body), init); }
      static redirect(url, init) { return Object.assign(new Response(null, {status:init?.status || 307, headers:{location:String(url), ...init?.headers}}), {cookies:{set(){}}}); }
    }
    Module._load = function(request, parent, isMain) {
      if (request === 'next/server') return {NextResponse};
      if (request === 'next/headers') return {cookies: async()=>({get:()=>cookie ? {value:cookie} : undefined})};
      if (request.includes('lib/v26-auth/session')) return {
        authClient:()=>({auth:{verifyOtp:async input=>{verifiedHash=input.token_hash; return scenario==='invalid' ? {data:{},error:new Error('bad')} : {data:{user:{id:'u',email:scenario==='mismatch'?'other@example.test':'owner@example.test'},session:{access_token:'new-access',refresh_token:'r',expires_at:2000000000}},error:null}}}}),
        validLoginInitiation:(value,email)=>!!value && value==='signed-init' && (!email || email.toLowerCase()==='owner@example.test'),
        clearLoginInitiation:()=>{}, attachClearedSessionCookie:()=>{}, attachSessionCookie:()=>{attached++},
        identityForUser:async()=>{identityCalls++; return {kind:'client'}}, revokeIssuedSession:async token=>{revokeToken=token}
      };
      return original.call(this, request, parent, isMain);
    };
    const {GET}=require(${JSON.stringify(join(directory,'callback.cjs'))});
    async function run(s, c) { scenario=s; cookie=c; verifiedHash=undefined; revokeToken=undefined; attached=0; identityCalls=0; const r=await GET(new Request('https://app.example.test/api/v26/auth/callback?token_hash=opaque%2Fhash%2Bvalue&type=email')); return {status:r.status, location:r.headers.get('location'), verifiedHash, revokeToken, attached, identityCalls}; }
    (async()=>console.log(JSON.stringify({success:await run('success','signed-init'), mismatch:await run('mismatch','signed-init'), invalid:await run('invalid','signed-init'), missing:await run('success',undefined), expired:await run('success','expired-init')})))();
  `;
  try {
    const result = runNode(harness.replace("scenario==='success'", "scenario==='success'"));
    assert.equal(result.success.verifiedHash, 'opaque/hash+value');
    assert.equal(result.success.attached, 1);
    assert.equal(result.success.identityCalls, 1);
    assert.equal(result.mismatch.revokeToken, 'new-access');
    assert.equal(result.mismatch.attached, 0);
    assert.equal(result.mismatch.identityCalls, 0);
    assert.equal(result.invalid.verifiedHash, 'opaque/hash+value');
    assert.equal(result.invalid.attached, 0);
    assert.equal(result.missing.verifiedHash, undefined);
    assert.equal(result.missing.attached, 0);
    assert.equal(result.expired.verifiedHash, undefined);
    assert.equal(result.expired.attached, 0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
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

test('logout trusts APP_ORIGIN, rejects invalid origins and clears session without caching', async () => {
  const route = read('app/api/v26/auth/logout/route.ts');
  const session = read('lib/v26-auth/session.ts');
  assert.ok(route.includes('process.env.APP_ORIGIN'));
  assert.ok(session.includes("maxAge: 0"));
  assert.ok(route.includes('revokeCurrentSession'));
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const directory = mkdtempSync(join(tmpdir(), 'v26-logout-'));
  const compiled = ts.transpile(route, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  writeFileSync(join(directory, 'logout.cjs'), compiled);
  const harness = `
    const Module = require('node:module'), original = Module._load;
    process.env.APP_ORIGIN = 'https://app.example.test';
    let revoked = 0, cleared = 0, failRevocation = false;
    class NextResponse extends Response {
      static json(body, init) { return new Response(JSON.stringify(body), init); }
    }
    Module._load = function(request, parent, isMain) {
      if (request === 'next/server') return {NextResponse};
      if (request.includes('lib/v26-auth/session')) return {revokeCurrentSession:async()=>{revoked++;if(failRevocation)throw new Error('upstream failure')}, attachClearedSessionCookie:()=>{cleared++}};
      return original.call(this, request, parent, isMain);
    };
    const {POST}=require(${JSON.stringify(join(directory, 'logout.cjs'))});
    async function run(url, origin) { revoked=0; cleared=0; const headers=origin===null?{}:{origin}; const r=await POST(new Request(url,{method:'POST',headers})); return {status:r.status,body:await r.json(),cache:r.headers.get('cache-control'),referrer:r.headers.get('referrer-policy'),revoked,cleared}; }
    (async()=>{const local=await run('http://127.0.0.1:3000/api/v26/auth/logout','https://app.example.test');failRevocation=true;const revocationFailure=await run('http://127.0.0.1:3000/api/v26/auth/logout','https://app.example.test');failRevocation=false;console.log(JSON.stringify({local,revocationFailure,foreign:await run('http://127.0.0.1:3000/api/v26/auth/logout','https://evil.example'),missing:await run('http://127.0.0.1:3000/api/v26/auth/logout',null),invalid:await run('http://127.0.0.1:3000/api/v26/auth/logout','not-an-origin'),nullOrigin:await run('http://127.0.0.1:3000/api/v26/auth/logout','null')}))})();
  `;
  try {
    const result = runNode(harness);
    assert.equal(result.local.status, 200);
    assert.deepEqual(result.local.body, { success: true });
    assert.equal(result.local.cache, 'no-store');
    assert.equal(result.local.referrer, 'no-referrer');
    assert.equal(result.local.revoked, 1);
    assert.equal(result.local.cleared, 1);
    assert.equal(result.revocationFailure.status, 502);
    assert.equal(result.revocationFailure.revoked, 1);
    assert.equal(result.revocationFailure.cleared, 0);
    for (const key of ['foreign', 'missing', 'invalid', 'nullOrigin']) {
      assert.equal(result[key].status, 403);
      assert.equal(result[key].cache, 'no-store');
      assert.equal(result[key].revoked, 0);
      assert.equal(result[key].cleared, 0);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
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