import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../../../lib/v26-auth/session';
import { setClientStatus } from '../../../../../../../lib/v26-admin/server';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'admin') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); const { id } = await context.params; if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid input' }, { status: 400, headers }); const body = await request.json(); if (!['active', 'suspended', 'closed'].includes(body.status)) return NextResponse.json({ error: 'Invalid input' }, { status: 400, headers }); const origin = request.headers.get('origin'); if (!process.env.APP_ORIGIN || origin !== process.env.APP_ORIGIN.replace(/\/$/, '')) return NextResponse.json({ error: 'Invalid request' }, { status: 403, headers }); await setClientStatus(identity, id, body.status); return NextResponse.json({ ok: true }, { headers }); }
  catch { return NextResponse.json({ error: 'Unavailable' }, { status: 503, headers }); }
}