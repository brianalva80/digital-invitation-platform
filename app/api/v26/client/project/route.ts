import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../lib/v26-auth/session';
import { getClientProject } from '../../../../../lib/v26-guests/server';
import { getClientRsvpSummary } from '../../../../../lib/v26-guests/server';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
export async function GET() { try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'client') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); const [project, rsvp] = await Promise.all([getClientProject(identity), getClientRsvpSummary(identity)]); return NextResponse.json({ project, rsvp }, { headers }); } catch { return NextResponse.json({ error: 'Unavailable' }, { status: 503, headers }); } }