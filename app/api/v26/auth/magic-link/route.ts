import { NextResponse } from 'next/server';
import { authClient } from '../../../../../lib/v26-auth/session';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ error: 'Permintaan tidak valid.' }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Permintaan tidak valid.' }, { status: 400 }); }
  const email = typeof body === 'object' && body !== null && 'email' in body ? String((body as { email: unknown }).email).trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: 'Masukkan alamat email yang valid.' }, { status: 400 });
  const client = authClient();
  const { error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: new URL('/api/v26/auth/callback', request.url).toString() } });
  if (error) return NextResponse.json({ error: 'Permintaan login tidak dapat diproses.' }, { status: 400 });
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}