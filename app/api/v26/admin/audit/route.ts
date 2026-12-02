import { NextResponse } from 'next/server';
import { currentIdentity } from '../../../../../lib/v26-auth/session';
import { adminAudit } from '../../../../../lib/v26-admin/server';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
export async function GET() { try { const identity = await currentIdentity(); if (!identity || identity.kind !== 'admin') return NextResponse.json({ error: 'Unavailable' }, { status: 401, headers }); return NextResponse.json({ events: await adminAudit(identity) }, { headers }); } catch { return NextResponse.json({ error: 'Unavailable' }, { status: 503, headers }); } }