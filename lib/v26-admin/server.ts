import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import type { Identity } from '../v26-auth/session';

const db = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Admin service is not configured');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
};
const adminActor = (identity: Identity) => {
  if (identity.kind !== 'admin' || !identity.adminIdentityId) throw new Error('Unavailable');
  return identity.adminIdentityId;
};

export async function adminAccounts(identity: Identity) {
  const { data, error } = await db().rpc('v26_admin_list_accounts', { p_actor: adminActor(identity) });
  if (error) throw new Error('Admin operation unavailable');
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const client = db();
  return Promise.all(rows.map(async (row: Record<string, unknown>) => {
    const authUserId = row.client_auth_user_id;
    const { data: result } = typeof authUserId === 'string' ? await client.auth.admin.getUserById(authUserId) : { data: { user: null } };
    const email = result?.user?.email ?? '';
    return { ...row, email };
  }));
}
export async function clientQuotaSummary(identity: Identity) {
  if (identity.kind !== 'client' || !identity.membershipId) throw new Error('Unavailable');
  const { data, error } = await db().rpc('v26_client_project_summary', { p_actor: identity.membershipId });
  if (error || !data?.[0]) throw new Error('Client summary unavailable');
  return data[0];
}

export function onboardingInput(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid input');
  const row = value as Record<string, unknown>;
  const email = typeof row.email === 'string' ? row.email.trim().toLowerCase() : '';
  const orderReference = typeof row.orderReference === 'string' ? row.orderReference.trim() : '';
  const siteKey = typeof row.siteKey === 'string' ? row.siteKey.trim() : '';
  const template = row.template;
  const quota = row.initialQuota;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !orderReference || orderReference.length > 120 ||
    !/^[a-z0-9][a-z0-9-]{0,62}$/.test(siteKey) ||
    !['secret-letter', 'cinematic-romance', 'wedding-editorial', 'enchanted-garden', 'our-story'].includes(String(template)) ||
    !Number.isInteger(quota) || Number(quota) < 0 || Number(quota) > 1_000_000) throw new Error('Invalid input');
  return { email, orderReference, siteKey, template: String(template), quota: Number(quota) };
}

export async function createClientProject(identity: Identity, value: unknown) {
  const input = onboardingInput(value);
  const client = db();
  let user: { id: string; email?: string } | undefined;
  for (let page = 1; page <= 20 && !user; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error('Auth provisioning unavailable');
    user = data.users.find(candidate => candidate.email?.toLowerCase() === input.email);
    if (data.users.length < 1000) break;
  }
  let created = false;
  if (!user) {
    const result = await client.auth.admin.createUser({ email: input.email, email_confirm: false, user_metadata: {} });
    if (result.error || !result.data.user) {
      // A concurrent retry may have created this email. Resolve it before failing.
      for (let page = 1; page <= 20 && !user; page++) {
        const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) break;
        user = data.users.find(candidate => candidate.email?.toLowerCase() === input.email);
        if (data.users.length < 1000) break;
      }
      if (!user) throw new Error('Auth provisioning unavailable');
    } else { user = result.data.user; created = true; }
  }
  const requestId = randomUUID();
  const { data, error } = await client.rpc('v26_admin_create_project', {
    p_actor: adminActor(identity), p_auth_user: user.id, p_order_reference: input.orderReference,
    p_site_key: input.siteKey, p_template_key: input.template, p_initial_quota: input.quota, p_request: requestId,
  });
  if (error || !data?.[0]) {
    if (created) await client.auth.admin.deleteUser(user.id).catch(() => undefined);
    throw new Error('Client project creation unavailable');
  }
  return { ...data[0], email: input.email, emailVerificationRequired: true };
}

export async function resendClientOnboarding(identity: Identity, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid input');
  const email = typeof (value as Record<string, unknown>).email === 'string'
    ? ((value as Record<string, string>).email).trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error('Invalid input');
  const client = db();
  let user: { id: string; email?: string; email_confirmed_at?: string | null } | undefined;
  for (let page = 1; page <= 20 && !user; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error('Onboarding unavailable');
    user = data.users.find(candidate => candidate.email?.toLowerCase() === email);
    if (data.users.length < 1000) break;
  }
  if (!user || user.email_confirmed_at) throw new Error('Onboarding unavailable');
  const { data: mapping, error: mappingError } = await client.rpc('v26_admin_resend_client_identity', {
    p_actor: adminActor(identity), p_auth_user: user.id,
  });
  if (mappingError || mapping !== true) throw new Error('Onboarding unavailable');
  const origin = process.env.APP_ORIGIN;
  if (!origin || new URL(origin).origin !== origin.replace(/\/$/, '')) throw new Error('Onboarding unavailable');
  const { error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: new URL('/api/v26/auth/callback', origin).toString() } });
  if (error) throw new Error('Onboarding unavailable');
  return { sent: true };
}

export async function setClientStatus(identity: Identity, accountId: string, status: string) {
  const { error } = await db().rpc('v26_admin_set_status', { p_actor: adminActor(identity), p_account: accountId, p_status: status, p_request: randomUUID() });
  if (error) throw new Error('Admin operation unavailable');
}
export async function adjustProjectQuota(identity: Identity, projectId: string, delta: number, reason: string) {
  const { data, error } = await db().rpc('v26_admin_adjust_quota', { p_actor: adminActor(identity), p_project: projectId, p_delta: delta, p_reason: reason, p_request: randomUUID() });
  if (error || !data?.[0]) throw new Error(error?.code === '23514' ? 'Invalid quota adjustment' : 'Admin operation unavailable');
  return data[0];
}
export async function adminAudit(identity: Identity) {
  const { data, error } = await db().rpc('v26_admin_audit_list', { p_actor: adminActor(identity), p_limit: 100 });
  if (error) throw new Error('Admin operation unavailable');
  return data ?? [];
}