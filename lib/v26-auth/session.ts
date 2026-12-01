import 'server-only';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';

const COOKIE = 'amp_v26_session';
const MAX_AGE = 60 * 60 * 8;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type Identity = {
  kind: 'admin' | 'client';
  userId: string;
  adminIdentityId?: string;
  accountId?: string;
  membershipId?: string;
  projectId?: string;
};

type SessionPayload = { version: 1; accessToken: string; refreshToken: string; expiresAt: number; absoluteExpiresAt: number };

function key() {
  const secret = process.env.V26_SESSION_ENCRYPTION_KEY;
  if (!secret || !/^[A-Za-z0-9_-]{43}$/.test(secret)) throw new Error('Authentication is not configured');
  const decoded = Buffer.from(secret, 'base64url');
  if (decoded.length !== 32) throw new Error('Authentication is not configured');
  return decoded;
}

function supabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) throw new Error('Authentication is not configured');
  return createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

function seal(value: SessionPayload) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(COOKIE));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

function open(value: string): SessionPayload | null {
  try {
    if (!/^[A-Za-z0-9_-]{80,8192}$/.test(value)) return null;
    const bytes = Buffer.from(value, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(COOKIE));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const payload = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString()) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (payload.version !== 1 || typeof payload.accessToken !== 'string' || typeof payload.refreshToken !== 'string' || !Number.isInteger(payload.expiresAt) || !Number.isInteger(payload.absoluteExpiresAt) || payload.absoluteExpiresAt <= now) return null;
    return payload;
  } catch {
    return null;
  }
}

export function attachClearedSessionCookie(response: NextResponse) {
  response.cookies.set(COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0 });
}

export function attachSessionCookie(response: NextResponse, accessToken: string, refreshToken: string, expiresAt: number, absoluteExpiresAt = Math.floor(Date.now() / 1000) + MAX_AGE) {
  response.cookies.set(COOKIE, seal({ version: 1, accessToken, refreshToken, expiresAt, absoluteExpiresAt }), {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: Math.max(0, absoluteExpiresAt - Math.floor(Date.now() / 1000)),
  });
}

const INIT_COOKIE = 'amp_v26_login_init';
export function createLoginInitiation(email: string) {
  const expiresAt = Math.floor(Date.now() / 1000) + 15 * 60;
  const emailDigest = createHmac('sha256', key()).update(email.trim().toLowerCase()).digest('base64url');
  const value = `${expiresAt}.${emailDigest}`;
  return `${value}.${createHmac('sha256', key()).update(value).digest('base64url')}`;
}

export function loginInitiationCookieValue(value: string) {
  return `${INIT_COOKIE}=${value}`;
}

export function validLoginInitiation(value: string | undefined, email?: string) {
  if (!value) return false;
  const parts = value.split('.');
  if (parts.length !== 3 || !/^\d+$/.test(parts[0]) || Number(parts[0]) <= Math.floor(Date.now() / 1000)) return false;
  const expectedSignature = createHmac('sha256', key()).update(`${parts[0]}.${parts[1]}`).digest('base64url');
  const signature = Buffer.from(parts[2]);
  const expectedSignatureBytes = Buffer.from(expectedSignature);
  if (signature.length !== expectedSignatureBytes.length || !timingSafeEqual(signature, expectedSignatureBytes)) return false;
  if (email === undefined) return true;
  const emailDigest = createHmac('sha256', key()).update(email.trim().toLowerCase()).digest('base64url');
  const digest = Buffer.from(parts[1]);
  const expectedDigest = Buffer.from(emailDigest);
  return digest.length === expectedDigest.length && timingSafeEqual(digest, expectedDigest);
}

export function attachLoginInitiation(response: NextResponse, value: string) {
  response.cookies.set(INIT_COOKIE, value, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v26/auth/callback', maxAge: 15 * 60 });
}

export function clearLoginInitiation(response: NextResponse) {
  response.cookies.set(INIT_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v26/auth/callback', maxAge: 0 });
}

export type AuthCheck = { identity: Identity | null; clearCookie?: boolean; rotated?: SessionPayload };

const refreshLocks = new Map<string, Promise<unknown>>();
async function serializeRefresh<T>(token: string, work: () => Promise<T>): Promise<T> {
  const pending = refreshLocks.get(token);
  if (pending) return pending as Promise<T>;
  const flight = work();
  refreshLocks.set(token, flight);
  try { return await flight; }
  finally { if (refreshLocks.get(token) === flight) refreshLocks.delete(token); }
}

export async function inspectSession(): Promise<AuthCheck> {
  const jar = await cookies();
  const raw = jar.get(COOKIE)?.value;
  if (!raw) return { identity: null };
  const payload = open(raw);
  if (!payload) return { identity: null, clearCookie: true };

  const client = supabase();
  let accessToken = payload.accessToken;
  let refreshToken = payload.refreshToken;
  let expiresAt = payload.expiresAt;
  let { data: userData, error: userError } = await client.auth.getUser(accessToken);
  let rotated: SessionPayload | undefined;
  if (expiresAt <= Math.floor(Date.now() / 1000) + 60) {
    const refreshed = await serializeRefresh(refreshToken, () => client.auth.refreshSession({ refresh_token: refreshToken }));
    if (refreshed.error || !refreshed.data.session) return { identity: null, clearCookie: true };
    accessToken = refreshed.data.session.access_token;
    refreshToken = refreshed.data.session.refresh_token;
    expiresAt = refreshed.data.session.expires_at ?? Math.floor(Date.now() / 1000) + refreshed.data.session.expires_in;
    rotated = { version: 1, accessToken, refreshToken, expiresAt, absoluteExpiresAt: payload.absoluteExpiresAt };
    ({ data: userData, error: userError } = await client.auth.getUser(accessToken));
  }
  if (userError || !userData.user || userData.user.is_anonymous) return { identity: null, clearCookie: true };
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) throw new Error('Authentication is not configured');
  const resolver = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await resolver.rpc('v26_resolve_identity', { p_auth_user_id: userData.user.id });
  if (error || !Array.isArray(data) || data.length !== 1) return { identity: null, clearCookie: true };
  const row = data[0] as Record<string, unknown>;
  if (row.identity_kind === 'admin' && typeof row.admin_identity_id === 'string' && uuid.test(row.admin_identity_id)) {
    if (rotated) await persistRotatedSession(rotated);
    return { identity: { kind: 'admin', userId: userData.user.id, adminIdentityId: row.admin_identity_id }, rotated };
  }
  if (row.identity_kind === 'client' && [row.account_id, row.membership_id, row.project_id].every(v => typeof v === 'string' && uuid.test(v as string))) {
    if (rotated) await persistRotatedSession(rotated);
    return { identity: { kind: 'client', userId: userData.user.id, accountId: row.account_id as string, membershipId: row.membership_id as string, projectId: row.project_id as string }, rotated };
  }
  return { identity: null, clearCookie: true };
}

export async function currentIdentity(): Promise<Identity | null> {
  const checked = await inspectSession();
  return checked.identity;
}

async function persistRotatedSession(session: SessionPayload) {
  // A Server Component render may be read-only; proxy.ts persists its rotation.
  try {
    const jar = await cookies();
    jar.set(COOKIE, seal(session), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: Math.max(0, session.absoluteExpiresAt - Math.floor(Date.now() / 1000)) });
  } catch { /* Middleware/route response owns persistence where render is read-only. */ }
}

export function attachRotatedSessionCookie(response: NextResponse, session: SessionPayload) {
  response.cookies.set(COOKIE, seal(session), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: Math.max(0, session.absoluteExpiresAt - Math.floor(Date.now() / 1000)) });
}

export function rotatedCookieHeader(cookieHeader: string, session: SessionPayload) {
  const parts = cookieHeader.split(';').map(part => part.trim()).filter(part => part && !part.startsWith(`${COOKIE}=`));
  parts.push(`${COOKIE}=${seal(session)}`);
  return parts.join('; ');
}

export async function revokeCurrentSession() {
  const raw = (await cookies()).get(COOKIE)?.value;
  const payload = raw ? open(raw) : null;
  if (!payload) return;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !url) throw new Error('Authentication is not configured');
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { error } = await admin.auth.admin.signOut(payload.accessToken, 'local');
  if (error) throw new Error('Unable to revoke session');
}

export async function revokeIssuedSession(accessToken: string) {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !url) throw new Error('Authentication is not configured');
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { error } = await admin.auth.admin.signOut(accessToken, 'local');
  if (error) throw new Error('Unable to revoke session');
}

export async function identityForUser(userId: string): Promise<Identity | null> {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !url) throw new Error('Authentication is not configured');
  const resolver = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await resolver.rpc('v26_resolve_identity', { p_auth_user_id: userId });
  if (error || !Array.isArray(data) || data.length !== 1) return null;
  const row = data[0] as Record<string, unknown>;
  if (row.identity_kind === 'admin' && typeof row.admin_identity_id === 'string' && uuid.test(row.admin_identity_id)) return { kind: 'admin', userId, adminIdentityId: row.admin_identity_id };
  if (row.identity_kind === 'client' && [row.account_id, row.membership_id, row.project_id].every(v => typeof v === 'string' && uuid.test(v as string))) return { kind: 'client', userId, accountId: row.account_id as string, membershipId: row.membership_id as string, projectId: row.project_id as string };
  return null;
}

export function authClient(): SupabaseClient { return supabase(); }