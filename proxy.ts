import { NextRequest, NextResponse } from 'next/server';
import { attachClearedSessionCookie, attachRotatedSessionCookie, inspectSession } from './lib/v26-auth/session';

export async function proxy(request: NextRequest) {
  const checked = await inspectSession();
  if (!checked.identity) {
    const response = NextResponse.redirect(new URL('/client/login', request.url));
    if (checked.clearCookie) attachClearedSessionCookie(response);
    return response;
  }
  const response = NextResponse.next();
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  if (checked.rotated) attachRotatedSessionCookie(response, checked.rotated);
  return response;
}

export const config = { matcher: ['/client/:path*', '/admin/v26/:path*'] };