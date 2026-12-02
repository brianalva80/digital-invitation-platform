import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../../../lib/v26-auth/session';
import { readInvitation, saveInvitation } from '../../../../../../../lib/v26-admin/content';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
function originAllowed(request: Request) { return request.headers.get('origin') === process.env.APP_ORIGIN?.replace(/\/$/, ''); }
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
 try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'admin') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); const { id } = await context.params; return NextResponse.json(await readInvitation(identity, id), { headers }); }
 catch { return NextResponse.json({ error: 'Unavailable' }, { status: 503, headers }); }
}
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
 if (!originAllowed(request)) return NextResponse.json({ error: 'Invalid request' }, { status: 403, headers });
 try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'admin') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); if (Number(request.headers.get('content-length') || 0) > 4_200_000) return NextResponse.json({ error: 'Content too large' }, { status: 413, headers }); const { id } = await context.params; const body = await request.json(); return NextResponse.json(await saveInvitation(identity, id, body.content, body.version), { headers }); }
 catch (error) { const conflict = error instanceof Error && error.message === 'Revision conflict'; const invalid = error instanceof Error && error.message === 'Invalid input'; return NextResponse.json({ error: conflict ? 'Revision conflict' : invalid ? 'Invalid content' : 'Invitation save unavailable' }, { status: conflict ? 409 : invalid ? 400 : 503, headers }); }
}