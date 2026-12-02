import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../lib/v26-auth/session';
import { listGuests, registerGuest } from '../../../../../lib/v26-guests/server';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
function originAllowed(request: Request) { try { const trusted = process.env.APP_ORIGIN; const origin = request.headers.get('origin'); return !!trusted && !!origin && new URL(trusted).origin === trusted.replace(/\/$/, '') && new URL(origin).origin === origin && new URL(origin).origin === new URL(trusted).origin; } catch { return false; } }
export async function GET() {
  try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'client') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); return NextResponse.json({ guests: await listGuests(identity) }, { headers }); }
  catch { return NextResponse.json({ error: 'Unavailable' }, { status: 503, headers }); }
}
export async function POST(request: Request) {
  if (!originAllowed(request)) return NextResponse.json({ error: 'Invalid request' }, { status: 403, headers });
  try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'client') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); const size = Number(request.headers.get('content-length') || 0); if (size > 4096) return NextResponse.json({ error: 'Invalid request' }, { status: 413, headers }); const result = await registerGuest(identity, await request.json()); return NextResponse.json(result, { status: 201, headers }); }
  catch (error) { const message = error instanceof Error && error.message === 'Invalid input' ? 'Invalid input' : error instanceof Error && error.message === 'Quota exhausted' ? 'Quota exhausted' : 'Unavailable'; return NextResponse.json({ error: message }, { status: message === 'Invalid input' ? 400 : message === 'Quota exhausted' ? 409 : 503, headers }); }
}