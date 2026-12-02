import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../../../lib/v26-auth/session';
import { setGuestSent } from '../../../../../../../lib/v26-guests/server';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try { const trusted = process.env.APP_ORIGIN, origin = request.headers.get('origin'); if (!trusted || !origin || new URL(trusted).origin !== trusted.replace(/\/$/, '') || new URL(origin).origin !== origin || new URL(origin).origin !== new URL(trusted).origin) throw new Error(); const identity = await currentIdentity(); if (!identity || identity.kind !== 'client') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); const body = await request.json(); if (!body || typeof body.sent !== 'boolean') return NextResponse.json({ error: 'Invalid input' }, { status: 400, headers }); const { id } = await context.params; await setGuestSent(identity, id, body.sent); return NextResponse.json({ success: true }, { headers }); }
  catch { return NextResponse.json({ error: 'Unavailable' }, { status: 404, headers }); }
}