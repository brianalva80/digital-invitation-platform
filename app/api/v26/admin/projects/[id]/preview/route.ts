import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../../../lib/v26-auth/session';
import { renderInvitationPreview } from '../../../../../../../lib/v26-admin/content';
export const runtime = 'nodejs';
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
 try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'admin') return new NextResponse('Unavailable', { status: 401, headers: { 'Cache-Control': 'private, no-store' } }); const { id } = await context.params; const html = await renderInvitationPreview(identity, id); return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'", 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' } }); }
 catch { return new NextResponse('Preview unavailable', { status: 503, headers: { 'Cache-Control': 'private, no-store' } }); }
}