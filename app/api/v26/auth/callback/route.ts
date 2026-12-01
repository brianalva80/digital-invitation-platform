import { NextResponse } from 'next/server';
import { authClient, attachClearedSessionCookie, attachSessionCookie, clearLoginInitiation, identityForUser, revokeIssuedSession, validLoginInitiation } from '../../../../../lib/v26-auth/session';
import { cookies } from 'next/headers';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const origin = process.env.APP_ORIGIN;
  if (!origin) return NextResponse.json({ error: 'Authentication is not configured' }, { status: 503, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  const trustedOrigin = new URL(origin);
  if (trustedOrigin.protocol !== 'https:' && process.env.NODE_ENV === 'production') return NextResponse.json({ error: 'Authentication is not configured' }, { status: 503 });
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  if (!tokenHash || tokenHash.length > 2048 || type !== 'email' || url.searchParams.has('code')) return NextResponse.redirect(new URL('/client/login?error=link', trustedOrigin), { headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  const initiation = (await cookies()).get('amp_v26_login_init')?.value;
  if (!validLoginInitiation(initiation)) {
    const denied = NextResponse.redirect(new URL('/client/login?error=browser', trustedOrigin), { headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
    clearLoginInitiation(denied);
    return denied;
  }
  const client = authClient();
  const { data, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type: 'email' });
  if (error || !data.session || !data.user || data.user.is_anonymous) return NextResponse.redirect(new URL('/client/login?error=link', trustedOrigin), { headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  if (!data.user.email || !validLoginInitiation(initiation, data.user.email)) {
    await revokeIssuedSession(data.session.access_token);
    const denied = NextResponse.redirect(new URL('/client/login?error=link', trustedOrigin), { headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
    clearLoginInitiation(denied);
    return denied;
  }
  const identity = await identityForUser(data.user.id);
  if (!identity) {
    const denied = NextResponse.redirect(new URL('/client/login?error=access', trustedOrigin), { headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
    attachClearedSessionCookie(denied);
    return denied;
  }
  const response = NextResponse.redirect(new URL(identity.kind === 'admin' ? '/admin/v26' : '/client', trustedOrigin), { headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  attachSessionCookie(response, data.session.access_token, data.session.refresh_token, data.session.expires_at ?? Math.floor(Date.now() / 1000) + data.session.expires_in);
  clearLoginInitiation(response);
  return response;
}