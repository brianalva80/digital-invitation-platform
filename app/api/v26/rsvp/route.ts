import { NextResponse } from 'next/server';
import { submitPublicRsvp } from '../../../../lib/v26-guests/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };

export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin');
    if (!origin || new URL(origin).origin !== origin || new URL(origin).origin !== new URL(request.url).origin) return NextResponse.json({ error: 'Unavailable' }, { status: 403, headers });
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return NextResponse.json({ error: 'Invalid input' }, { status: 415, headers });
    const length = Number(request.headers.get('content-length') || 0);
    if (length > 2048) return NextResponse.json({ error: 'Invalid input' }, { status: 413, headers });
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.token !== 'string' || !['attending', 'not_attending'].includes(body.attendance) || typeof body.message !== 'string' || body.message.length > 300) return NextResponse.json({ error: 'Invalid input' }, { status: 400, headers });
    await submitPublicRsvp(body.token, body.attendance, body.message);
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error && error.message === 'Invalid input' ? 'Invalid input' : 'Unavailable' }, { status: error instanceof Error && error.message === 'Invalid input' ? 400 : 404, headers });
  }
}