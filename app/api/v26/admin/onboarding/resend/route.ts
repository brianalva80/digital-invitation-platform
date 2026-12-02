import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../../lib/v26-auth/session';
import { resendClientOnboarding } from '../../../../../../lib/v26-admin/server';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };

export async function POST(request: Request) {
  if (request.headers.get('origin') !== process.env.APP_ORIGIN?.replace(/\/$/, '')) return NextResponse.json({ error: 'Unavailable' }, { status: 403, headers });
  try {
    const identity = await currentIdentity();
    if (!identity || identity.kind !== 'admin') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers });
    const length = Number(request.headers.get('content-length') || 0);
    if (length > 1024) return NextResponse.json({ error: 'Unavailable' }, { status: 413, headers });
    await resendClientOnboarding(identity, await request.json());
    return NextResponse.json({ ok: true }, { headers });
  } catch {
    return NextResponse.json({ error: 'Onboarding unavailable' }, { status: 503, headers });
  }
}