import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../../../lib/v26-auth/session';
import { retrieveGuestToken } from '../../../../../../../lib/v26-guests/server';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try { const trusted = process.env.APP_ORIGIN, origin = request.headers.get('origin'); if (!trusted || !origin || new URL(trusted).origin !== trusted.replace(/\/$/, '') || new URL(origin).origin !== origin || new URL(origin).origin !== new URL(trusted).origin) throw new Error(); const identity = await currentIdentity(); if (!identity || identity.kind !== 'client') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); const { id } = await context.params; return NextResponse.json({ token: await retrieveGuestToken(identity, id) }, { headers }); }
  catch { return NextResponse.json({ error: 'Unavailable' }, { status: 404, headers }); }
}