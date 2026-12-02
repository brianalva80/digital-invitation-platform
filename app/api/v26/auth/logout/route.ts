import { NextResponse } from 'next/server';
import { attachClearedSessionCookie, revokeCurrentSession } from '../../../../../lib/v26-auth/session';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const trustedOrigin = process.env.APP_ORIGIN;
  let origin: URL;
  let requestOrigin: URL;
  try {
    if (!trustedOrigin) throw new Error('Missing trusted origin');
    origin = new URL(trustedOrigin);
    const header = request.headers.get('origin');
    if (!header) throw new Error('Missing request origin');
    requestOrigin = new URL(header);
    if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== trustedOrigin.replace(/\/$/, '') || requestOrigin.origin !== header) throw new Error('Invalid origin');
  } catch {
    const response = NextResponse.json({ error: 'Permintaan tidak valid.' }, { status: 403 });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }
  if (requestOrigin.origin !== origin.origin) {
    const response = NextResponse.json({ error: 'Permintaan tidak valid.' }, { status: 403 });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }
  try {
    await revokeCurrentSession();
  } catch {
    const response = NextResponse.json({ error: 'Logout gagal. Silakan coba lagi.' }, { status: 502 });
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  }
  const response = NextResponse.json({ success: true }, { status: 200 });
  attachClearedSessionCookie(response);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}