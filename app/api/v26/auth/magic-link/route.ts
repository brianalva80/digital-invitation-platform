import { NextResponse } from 'next/server';
import { attachLoginInitiation, authClient, createLoginInitiation } from '../../../../../lib/v26-auth/session';
import { createHash } from 'node:crypto';

export const runtime = 'nodejs';

const genericResponse = () => NextResponse.json({ ok: true, message: 'Jika email terdaftar dan aksesnya aktif, tautan login akan dikirim.' }, { headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
const attempts = new Map<string, { count: number; resetAt: number }>();
let lastSweep = 0;

export async function POST(request: Request) {
  const address = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const bucket = createHash('sha256').update(address).digest('hex');
  const now = Date.now();
  if (now - lastSweep > 60_000) {
    for (const [key, item] of attempts) if (item.resetAt <= now) attempts.delete(key);
    lastSweep = now;
  }
  const prior = attempts.get(bucket);
  if (prior && prior.resetAt > now && prior.count >= 5) return NextResponse.json({ error: 'Coba lagi nanti.' }, { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(Math.ceil((prior.resetAt - now) / 1000)) } });
  if (!prior || prior.resetAt <= now) attempts.set(bucket, { count: 1, resetAt: now + 15 * 60_000 });
  else prior.count += 1;
  const origin = process.env.APP_ORIGIN;
  if (!origin) return NextResponse.json({ error: 'Authentication is not configured' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const trustedOrigin = new URL(origin);
  if (request.headers.get('origin') !== trustedOrigin.origin) return NextResponse.json({ error: 'Permintaan tidak valid.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Permintaan tidak valid.' }, { status: 400 }); }
  const email = typeof body === 'object' && body !== null && 'email' in body ? String((body as { email: unknown }).email).trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: 'Masukkan alamat email yang valid.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  try {
    const client = authClient();
    await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: new URL('/api/v26/auth/callback', trustedOrigin).toString() } });
  } catch { /* Keep request and configuration failures from becoming an account oracle. */ }
  const response = genericResponse();
  attachLoginInitiation(response, createLoginInitiation(email));
  return response;
}