import { redirect } from 'next/navigation';
import { currentIdentity } from '../../../lib/v26-auth/session';

export const dynamic = 'force-dynamic';

export default async function AdminHome() {
  const identity = await currentIdentity();
  if (!identity) redirect('/client/login');
  if (identity.kind !== 'admin') redirect('/client');
  return <main className="shell account"><p className="eyebrow">PRIVATE ADMIN AREA</p><h1>Admin identity verified</h1><p>Admin operations are not part of the authentication milestone.</p><form action="/api/v26/auth/logout" method="post"><button type="submit">Keluar</button></form></main>;
}