import { redirect } from 'next/navigation';
import { currentIdentity } from '../../lib/v26-auth/session';
import { LogoutButton } from '../../components/v26-auth/logout-button';
import { GuestDashboard } from '../../components/v26-guests/dashboard';

export const dynamic = 'force-dynamic';

export default async function ClientHome() {
  const identity = await currentIdentity();
  if (!identity) redirect('/client/login');
  if (identity.kind === 'admin') redirect('/admin/v26');
  return <main className="shell account"><header className="v26-page-header"><div><p className="eyebrow">PRIVATE CLIENT AREA</p><h1>Guest dashboard</h1><p>Manage guest details and share personalized invitations.</p></div><LogoutButton /></header><GuestDashboard /></main>;
}