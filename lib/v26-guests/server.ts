import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { Identity } from '../v26-auth/session';

const b64key = (name: string) => {
  const value = process.env[name];
  if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw new Error('Guest service is not configured');
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== 32) throw new Error('Guest service is not configured');
  return bytes;
};
const db = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !service) throw new Error('Guest service is not configured');
  return createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
};
const scope = (identity: Identity) => {
  if (identity.kind !== 'client' || !identity.membershipId || !identity.projectId) throw new Error('Unavailable');
  return { p_actor: identity.membershipId, p_project: identity.projectId };
};
const tokenCrypto = (tokenId: string, guestId: string, projectId: string, token: string) => {
  const key = b64key('V26_GUEST_ENCRYPTION_KEY');
  const version = Number(process.env.V26_GUEST_ENCRYPTION_KEY_VERSION);
  if (!Number.isInteger(version) || version < 1 || version > 32767) throw new Error('Guest service is not configured');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(`${tokenId}:${guestId}:${projectId}`));
  const encrypted = Buffer.concat([cipher.update(token), cipher.final(), cipher.getAuthTag()]);
  return { ciphertext: encrypted, nonce, version };
};
export function guestInput(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid input');
  const row = value as Record<string, unknown>;
  if (typeof row.name !== 'string') throw new Error('Invalid input');
  const name = row.name.normalize('NFC').trim();
  if (!name || name.length > 160 || /[\u0000-\u001f\u007f]/u.test(name)) throw new Error('Invalid input');
  let phone: string | null = null;
  if (row.phone !== undefined && row.phone !== null && row.phone !== '') {
    if (typeof row.phone !== 'string' || !/^\+[1-9][0-9]{1,14}$/.test(row.phone)) throw new Error('Invalid input');
    phone = row.phone;
  }
  return { name, phone };
}
export async function listGuests(identity: Identity) {
  const { data, error } = await db().rpc('v26_guest_list', scope(identity));
  if (error) throw new Error('Guest operation unavailable');
  return data;
}
export async function getClientProject(identity: Identity) {
  const actor = scope(identity);
  const { data, error } = await db().rpc('v26_client_project_summary', actor);
  if (error || !data?.[0]) throw new Error('Guest operation unavailable');
  return data[0];
}
export async function registerGuest(identity: Identity, input: unknown) {
  const { name, phone } = guestInput(input);
  const { projectId } = identity;
  const actor = scope(identity);
  const guestId = randomUUID();
  const tokenId = randomUUID();
  const token = randomBytes(32).toString('base64url');
  const digest = createHmac('sha256', b64key('V26_GUEST_TOKEN_DIGEST_KEY')).update(token).digest();
  const encrypted = tokenCrypto(tokenId, guestId, projectId!, token);
  const { data, error } = await db().rpc('v26_guest_register', { ...actor, p_name: name, p_phone: phone, p_digest: `\\x${digest.toString('hex')}`, p_ciphertext: `\\x${encrypted.ciphertext.toString('hex')}`, p_key_version: encrypted.version, p_nonce: `\\x${encrypted.nonce.toString('hex')}`, p_guest_id: guestId, p_token_id: tokenId });
  if (error || !data?.[0]) throw new Error(error?.code === '23514' ? 'Quota exhausted' : 'Guest operation unavailable');
  return { guestId: data[0].guest_id, token };
}
export async function updateGuest(identity: Identity, guestId: string, value: unknown) {
  const row = value as Record<string, unknown>;
  if (!row || !Number.isSafeInteger(row.version) || (row.version as number) < 1) throw new Error('Invalid input');
  const { name, phone } = guestInput(value);
  const { data, error } = await db().rpc('v26_guest_update', { ...scope(identity), p_guest: guestId, p_version: row.version, p_name: name, p_phone: phone });
  if (error) throw new Error('Guest operation unavailable');
  return { version: data };
}
export async function revokeGuest(identity: Identity, guestId: string) {
  const { error } = await db().rpc('v26_guest_revoke', { ...scope(identity), p_guest: guestId });
  if (error) throw new Error('Guest operation unavailable');
}
export async function setGuestSent(identity: Identity, guestId: string, sent: boolean) {
  const { error } = await db().rpc('v26_guest_sent', { ...scope(identity), p_guest: guestId, p_sent: sent });
  if (error) throw new Error('Guest operation unavailable');
}
export async function retrieveGuestToken(identity: Identity, guestId: string) {
  const { data, error } = await db().rpc('v26_guest_retrieve_token', { ...scope(identity), p_guest: guestId });
  const row = data?.[0];
  if (error || !row) throw new Error('Guest operation unavailable');
  const key = b64key('V26_GUEST_ENCRYPTION_KEY');
  const encrypted = Buffer.from(String(row.token_ciphertext).replace(/^\\x/, ''), 'hex');
  const decrypt = createDecipheriv('aes-256-gcm', key, Buffer.from(String(row.encryption_nonce).replace(/^\\x/, ''), 'hex'));
  decrypt.setAAD(Buffer.from(`${row.token_id}:${row.guest_id}:${row.project_id}`));
  decrypt.setAuthTag(encrypted.subarray(-16));
  const token = Buffer.concat([decrypt.update(encrypted.subarray(0, -16)), decrypt.final()]).toString();
  return token;
}

export async function resolvePublicGuest(token: string) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const digest = createHmac('sha256', b64key('V26_GUEST_TOKEN_DIGEST_KEY')).update(token).digest();
  const { data, error } = await db().rpc('v26_public_resolve_guest', { p_digest: `\\x${digest.toString('hex')}` });
  if (error || !Array.isArray(data) || data.length !== 1) return null;
  const row = data[0] as Record<string, unknown>;
  if (typeof row.display_name !== 'string' || !Number.isSafeInteger(row.revision) || !row.content_snapshot) return null;
  return { name: row.display_name, snapshot: row.content_snapshot, revision: row.revision as number };
}

export async function submitPublicRsvp(token: string, attendance: 'attending' | 'not_attending', message: string) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token) || !['attending', 'not_attending'].includes(attendance) || typeof message !== 'string' || message.length > 300) throw new Error('Invalid input');
  const digest = createHmac('sha256', b64key('V26_GUEST_TOKEN_DIGEST_KEY')).update(token).digest();
  const { data, error } = await db().rpc('v26_public_submit_rsvp', { p_digest: `\\x${digest.toString('hex')}`, p_attendance: attendance, p_message: message.normalize('NFC') });
  if (error || !data?.[0]) throw new Error('RSVP unavailable');
}

export async function getClientRsvpSummary(identity: Identity) {
  const { data, error } = await db().rpc('v26_client_rsvp_summary', { p_actor: scope(identity).p_actor });
  if (error || !data?.[0]) throw new Error('RSVP summary unavailable');
  return data[0] as { attending: number; not_attending: number; no_response: number };
}