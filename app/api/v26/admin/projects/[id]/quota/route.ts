import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../../../lib/v26-auth/session';
import { adjustProjectQuota } from '../../../../../../../lib/v26-admin/server';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'admin') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); if (request.headers.get('origin') !== process.env.APP_ORIGIN?.replace(/\/$/, '')) return NextResponse.json({ error: 'Invalid request' }, { status: 403, headers }); const { id } = await context.params; const body = await request.json(); if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isInteger(body.delta) || typeof body.reason !== 'string') return NextResponse.json({ error: 'Invalid input' }, { status: 400, headers }); return NextResponse.json(await adjustProjectQuota(identity, id, body.delta, body.reason), { headers }); }
  catch (error) { return NextResponse.json({ error: error instanceof Error && error.message === 'Invalid quota adjustment' ? 'Invalid quota adjustment' : 'Unavailable' }, { status: error instanceof Error && error.message === 'Invalid quota adjustment' ? 409 : 503, headers }); }
}