import { redirect } from 'next/navigation';
import { currentIdentity } from '../../lib/v26-auth/session';

export const dynamic = 'force-dynamic';

export default async function ClientHome() {
  const identity = await currentIdentity();
  if (!identity) redirect('/client/login');
  if (identity.kind === 'admin') redirect('/admin/v26');
  return <main className="shell account"><p className="eyebrow">PRIVATE CLIENT AREA</p><h1>Client access verified</h1><p>Dashboard data operations will be added in the next authorized milestone.</p><form action="/api/v26/auth/logout" method="post"><button type="submit">Keluar</button></form></main>;
}