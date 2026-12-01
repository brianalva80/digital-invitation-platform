import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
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

type SessionPayload = { version: 1; accessToken: string; refreshToken: string; expiresAt: number };

function key() {
  const secret = process.env.V26_SESSION_ENCRYPTION_KEY;
  if (!secret || !/^[A-Za-z0-9_-]{43}$/.test(secret)) throw new Error('Authentication is not configured');
  const decoded = Buffer.from(secret, 'base64url');
  if (decoded.length !== 32) throw new Error('Authentication is not configured');
  return decoded;
}

function supabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error('Authentication is not configured');
  return createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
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
    if (payload.version !== 1 || typeof payload.accessToken !== 'string' || typeof payload.refreshToken !== 'string' || !Number.isInteger(payload.expiresAt) || payload.expiresAt <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function attachClearedSessionCookie(response: NextResponse) {
  response.cookies.set(COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0 });
}

export function attachSessionCookie(response: NextResponse, accessToken: string, refreshToken: string, expiresAt: number) {
  response.cookies.set(COOKIE, seal({ version: 1, accessToken, refreshToken, expiresAt: Math.min(expiresAt, Math.floor(Date.now() / 1000) + MAX_AGE) }), {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: MAX_AGE,
  });
}

export type AuthCheck = { identity: Identity | null; clearCookie?: boolean; rotated?: SessionPayload };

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
  if (userError && expiresAt <= Math.floor(Date.now() / 1000) + 60) {
    const refreshed = await client.auth.refreshSession({ refresh_token: refreshToken });
    if (refreshed.error || !refreshed.data.session) return { identity: null, clearCookie: true };
    accessToken = refreshed.data.session.access_token;
    refreshToken = refreshed.data.session.refresh_token;
    expiresAt = refreshed.data.session.expires_at ?? Math.floor(Date.now() / 1000) + refreshed.data.session.expires_in;
    rotated = { version: 1, accessToken, refreshToken, expiresAt };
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
    return { identity: { kind: 'admin', userId: userData.user.id, adminIdentityId: row.admin_identity_id }, rotated };
  }
  if (row.identity_kind === 'client' && [row.account_id, row.membership_id, row.project_id].every(v => typeof v === 'string' && uuid.test(v as string))) {
    return { identity: { kind: 'client', userId: userData.user.id, accountId: row.account_id as string, membershipId: row.membership_id as string, projectId: row.project_id as string }, rotated };
  }
  return { identity: null, clearCookie: true };
}

export async function currentIdentity(): Promise<Identity | null> {
  const checked = await inspectSession();
  if (checked.rotated) return null;
  return checked.identity;
}

export function attachRotatedSessionCookie(response: NextResponse, session: SessionPayload) {
  response.cookies.set(COOKIE, seal({ ...session, expiresAt: Math.min(session.expiresAt, Math.floor(Date.now() / 1000) + MAX_AGE) }), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: MAX_AGE });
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