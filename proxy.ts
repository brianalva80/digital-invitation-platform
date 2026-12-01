import { NextRequest, NextResponse } from 'next/server';
import { attachClearedSessionCookie, attachRotatedSessionCookie, inspectSession, rotatedCookieHeader } from './lib/v26-auth/session';

export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === '/client/login') return NextResponse.next();
  const checked = await inspectSession();
  if (!checked.identity) {
    const response = NextResponse.redirect(new URL('/client/login', request.url));
    if (checked.clearCookie) attachClearedSessionCookie(response);
    return response;
  }
  const headers = new Headers(request.headers);
  if (checked.rotated) headers.set('cookie', rotatedCookieHeader(request.headers.get('cookie') ?? '', checked.rotated));
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  if (checked.rotated) attachRotatedSessionCookie(response, checked.rotated);
  return response;
}

export const config = { matcher: ['/client/:path+', '/admin/v26/:path+'] };