import { NextResponse } from 'next/server';
import { attachClearedSessionCookie, revokeCurrentSession } from '../../../../../lib/v26-auth/session';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ error: 'Permintaan tidak valid.' }, { status: 403 });
  try { await revokeCurrentSession(); } catch { /* Always clear local cookie even when upstream revocation fails. */ }
  const response = NextResponse.redirect(new URL('/client/login', request.url), 303);
  attachClearedSessionCookie(response);
  return response;
}