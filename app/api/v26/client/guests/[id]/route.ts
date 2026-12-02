import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../../lib/v26-auth/session';
import { revokeGuest, updateGuest } from '../../../../../../lib/v26-guests/server';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
function originAllowed(request: Request) { try { const trusted = process.env.APP_ORIGIN; const origin = request.headers.get('origin'); return !!trusted && !!origin && new URL(trusted).origin === trusted.replace(/\/$/, '') && new URL(origin).origin === origin && new URL(origin).origin === new URL(trusted).origin; } catch { return false; } }
type Context = { params: Promise<{ id: string }> };
export async function PATCH(request: Request, context: Context) {
  if (!originAllowed(request)) return NextResponse.json({ error: 'Invalid request' }, { status: 403, headers });
  try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'client') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); const { id } = await context.params; const size = Number(request.headers.get('content-length') || 0); if (size > 4096) return NextResponse.json({ error: 'Invalid request' }, { status: 413, headers }); return NextResponse.json(await updateGuest(identity, id, await request.json()), { headers }); }
  catch { return NextResponse.json({ error: 'Unavailable' }, { status: 404, headers }); }
}
export async function DELETE(request: Request, context: Context) {
  if (!originAllowed(request)) return NextResponse.json({ error: 'Invalid request' }, { status: 403, headers });
  try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'client') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); const { id } = await context.params; await revokeGuest(identity, id); return NextResponse.json({ success: true }, { headers }); }
  catch { return NextResponse.json({ error: 'Unavailable' }, { status: 404, headers }); }
}