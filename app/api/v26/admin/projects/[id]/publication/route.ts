import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../../../lib/v26-auth/session';
import { publishInvitation } from '../../../../../../../lib/v26-admin/content';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
 if (request.headers.get('origin') !== process.env.APP_ORIGIN?.replace(/\/$/, '')) return NextResponse.json({ error: 'Invalid request' }, { status: 403, headers });
 try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'admin') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); const body = await request.json(); if (typeof body.unpublish !== 'boolean') return NextResponse.json({ error: 'Invalid input' }, { status: 400, headers }); const { id } = await context.params; return NextResponse.json(await publishInvitation(identity, id, body.unpublish), { headers }); }
 catch { return NextResponse.json({ error: 'Publication unavailable' }, { status: 503, headers }); }
}