import { NextResponse } from 'next/server';
import { attachClearedSessionCookie } from '../../../../../lib/v26-auth/session';

export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ error: 'Permintaan tidak valid.' }, { status: 403 });
  const response = NextResponse.redirect(new URL('/client/login', request.url), 303);
  attachClearedSessionCookie(response);
  return response;
}