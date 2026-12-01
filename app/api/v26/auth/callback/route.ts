import { NextResponse } from 'next/server';
import { authClient, attachClearedSessionCookie, attachSessionCookie, identityForUser } from '../../../../../lib/v26-auth/session';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  if ((!code && (!tokenHash || tokenHash.length > 2048 || type !== 'email')) || (code && code.length > 2048)) return NextResponse.redirect(new URL('/client/login?error=link', url.origin));
  if (request.headers.get('sec-fetch-site') === 'cross-site') return NextResponse.redirect(new URL('/client/login?error=link', url.origin));
  const client = authClient();
  const { data, error } = code
    ? await client.auth.exchangeCodeForSession(code)
    : await client.auth.verifyOtp({ token_hash: tokenHash!, type: 'email' });
  if (error || !data.session || !data.user || data.user.is_anonymous) return NextResponse.redirect(new URL('/client/login?error=link', url.origin));
  const identity = await identityForUser(data.user.id);
  if (!identity) {
    const denied = NextResponse.redirect(new URL('/client/login?error=access', url.origin));
    attachClearedSessionCookie(denied);
    return denied;
  }
  const response = NextResponse.redirect(new URL(identity.kind === 'admin' ? '/admin/v26' : '/client', url.origin));
  attachSessionCookie(response, data.session.access_token, data.session.refresh_token, data.session.expires_at ?? Math.floor(Date.now() / 1000) + data.session.expires_in);
  return response;
}