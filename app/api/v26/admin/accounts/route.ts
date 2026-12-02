import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../lib/v26-auth/session';
import { adminAccounts, createClientProject, onboardingInput } from '../../../../../lib/v26-admin/server';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
function allowed(request: Request) { try { const trusted = process.env.APP_ORIGIN; const origin = request.headers.get('origin'); return !!trusted && !!origin && new URL(trusted).origin === trusted.replace(/\/$/, '') && new URL(origin).origin === new URL(trusted).origin; } catch { return false; } }
export async function GET() {
  try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'admin') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); return NextResponse.json({ accounts: await adminAccounts(identity) }, { headers }); }
  catch { return NextResponse.json({ error: 'Unavailable' }, { status: 503, headers }); }
}
export async function POST(request: Request) {
  if (!allowed(request)) return NextResponse.json({ error: 'Invalid request' }, { status: 403, headers });
  try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'admin') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); if (Number(request.headers.get('content-length') || 0) > 4096) return NextResponse.json({ error: 'Invalid input' }, { status: 413, headers }); const input = await request.json(); onboardingInput(input); return NextResponse.json(await createClientProject(identity, input), { status: 201, headers }); }
  catch (error) { const invalid = error instanceof Error && error.message === 'Invalid input'; return NextResponse.json({ error: invalid ? 'Invalid input' : 'Unavailable' }, { status: invalid ? 400 : 503, headers }); }
}