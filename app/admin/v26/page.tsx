import { redirect } from 'next/navigation';
import { currentIdentity } from '../../../lib/v26-auth/session';
import { LogoutButton } from '../../../components/v26-auth/logout-button';
import { AdminDashboard } from '../../../components/v26-admin/dashboard';

export const dynamic = 'force-dynamic';

export default async function AdminHome() {
  const identity = await currentIdentity();
  if (!identity) redirect('/client/login');
  if (identity.kind !== 'admin') redirect('/client');
  return <main className="shell account"><header className="v26-page-header"><div><p className="eyebrow">PRIVATE ADMIN AREA</p><h1>Account and project management</h1><p>Manage client access, invitation projects, quota, and administrative history.</p></div><LogoutButton /></header><AdminDashboard /></main>;
}