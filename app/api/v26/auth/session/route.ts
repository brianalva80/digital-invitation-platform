import { NextResponse } from 'next/server';
import { attachClearedSessionCookie, attachRotatedSessionCookie, inspectSession } from '../../../../../lib/v26-auth/session';

export const runtime = 'nodejs';

export async function GET() {
  const checked = await inspectSession();
  const response = NextResponse.json({ identity: checked.identity ? { kind: checked.identity.kind } : null }, { headers: { 'Cache-Control': 'no-store' } });
  if (checked.clearCookie) attachClearedSessionCookie(response);
  else if (checked.rotated) attachRotatedSessionCookie(response, checked.rotated);
  return response;
}