import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { validateDraft } from '../cloud/draft.mjs';
import { Engine } from '../cloud/v14-engine.mjs';
import type { Identity } from '../v26-auth/session';

const templates = Object.keys(Engine.variants);
const db = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Content service unavailable');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
};
const actor = (identity: Identity) => {
  if (identity.kind !== 'admin' || !identity.adminIdentityId) throw new Error('Unavailable');
  return identity.adminIdentityId;
};
const projectId = (id: string) => { if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Invalid input'); return id; };
const bundle = async () => {
  const source = await readFile(`${process.cwd()}/admin-studio/bundle-v14.js`, 'utf8');
  const json = source.replace(/^const AMPlOP_V14_BUNDLE = /, '').replace(/;\s*$/, '');
  return JSON.parse(json) as Record<string, unknown>;
};

export function validateInvitationContent(value: unknown) {
  const content = validateDraft(value);
  if (!templates.includes(content.slug)) throw new Error('Invalid input');
  return content;
}

async function publicMedia(identity: Identity, content: ReturnType<typeof validateInvitationContent>, project: string) {
  const service = db();
  const uploads: Record<string, string> = {};
  for (const [slot, dataUrl] of Object.entries(content.uploads)) {
    const match = /^data:(image\/webp|audio\/(?:mpeg|wav|ogg|mp4));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) throw new Error('Invalid media');
    const bytes = Buffer.from(match[2], 'base64');
    const signatureValid = match[1] === 'image/webp'
      ? bytes.length >= 12 && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP'
      : match[1] === 'audio/mpeg' ? bytes.length >= 3 && bytes.subarray(0, 3).toString() === 'ID3'
        : match[1] === 'audio/wav' ? bytes.length >= 12 && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WAVE'
          : match[1] === 'audio/ogg' ? bytes.subarray(0, 4).toString() === 'OggS'
            : bytes.length >= 12 && bytes.subarray(4, 8).toString() === 'ftyp';
    if (!signatureValid) throw new Error('Invalid media');
    const image = match[1] === 'image/webp';
    const max = image ? 2 * 1024 * 1024 : 8 * 1024 * 1024;
    if (!bytes.length || bytes.length > max) throw new Error('Invalid media');
    const key = `${project}/${randomUUID()}.${image ? 'webp' : match[1].split('/')[1]}`;
    const kind = image ? 'image' : 'audio';
    const sha = createHash('sha256').update(bytes).digest();
    const { error: uploadError } = await service.storage.from('v26-invitation-media').upload(key, bytes, { contentType: match[1], upsert: false });
    if (uploadError) throw new Error('Media storage unavailable');
    const { error: metadataError } = await service.rpc('v26_admin_register_media', {
      p_actor: actor(identity), p_project: project, p_object_key: key, p_kind: kind,
      p_type: match[1], p_size: bytes.length, p_sha256: `\\x${sha.toString('hex')}`,
    });
    if (metadataError) { await service.storage.from('v26-invitation-media').remove([key]); throw new Error('Media storage unavailable'); }
    const publishedKey = `${project}/${randomUUID()}.${image ? 'webp' : match[1].split('/')[1]}`;
    const { error: publishedUploadError } = await service.storage.from('v26-published-media').upload(publishedKey, bytes, { contentType: match[1], upsert: false });
    if (publishedUploadError) { await service.storage.from('v26-invitation-media').remove([key]); throw new Error('Media storage unavailable'); }
    const { data } = service.storage.from('v26-published-media').getPublicUrl(publishedKey);
    uploads[slot] = data.publicUrl;
  }
  return { ...content, uploads };
}

export async function readInvitation(identity: Identity, id: string) {
  const { data, error } = await db().rpc('v26_admin_read_invitation', { p_actor: actor(identity), p_project: projectId(id) });
  if (error || !data?.[0]) throw new Error('Invitation unavailable');
  return data[0] as { content: unknown | null; draft_version: number; project_status: string; active_revision_id: string | null; active_revision: number | null };
}

export async function saveInvitation(identity: Identity, id: string, value: unknown, version: number) {
  const content = validateInvitationContent(value);
  if (!Number.isSafeInteger(version) || version < 0) throw new Error('Invalid input');
  const { data, error } = await db().rpc('v26_admin_save_invitation', { p_actor: actor(identity), p_project: projectId(id), p_content: content, p_expected_version: version });
  if (error) throw new Error(error.code === '40001' ? 'Revision conflict' : 'Invitation save unavailable');
  return { version: data as number };
}

export async function renderInvitationPreview(identity: Identity, id: string) {
  const row = await readInvitation(identity, id);
  if (!row.content) throw new Error('No saved invitation draft');
  const content = validateInvitationContent(row.content);
  const assets = await bundle();
  const html = Engine.render({ ...assets, audioRuntime: '' }, content.data, content.slug, content.settings, content.uploads, content.experience)
    .replace(/<section\b[^>]*\bid="rsvp"[^>]*>[\s\S]*?<\/section>/gi, '')
    .replace(/<form\b[^>]*>[\s\S]*?<\/form>/gi, '')
    .replace(/<a\b[^>]*href="#rsvp"[^>]*>[\s\S]*?<\/a>/gi, '')
    .replace(/<button\b[^>]*data-event="rsvp"[^>]*>[\s\S]*?<\/button>/gi, '');
  return html.replace('</body>', '<aside style="position:fixed;z-index:2147483647;bottom:8px;left:8px;padding:8px;background:#392d29;color:white;font:12px system-ui">AMPLOP · Private admin preview · RSVP unavailable</aside></body>');
}

export async function validatePublishedContent(value: unknown) {
  const raw = value as Record<string, unknown>;
  const uploads = raw && typeof raw.uploads === 'object' && raw.uploads !== null ? raw.uploads as Record<string, unknown> : {};
  const hydrated: Record<string, string> = {};
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error('Content service unavailable');
  const storagePrefix = `${url.replace(/\/$/, '')}/storage/v1/object/public/v26-published-media/`;
  for (const [slot, value] of Object.entries(uploads)) {
    if (typeof value !== 'string' || !value.startsWith(storagePrefix)) throw new Error('Invalid media reference');
    const key = decodeURIComponent(value.slice(storagePrefix.length));
    if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:webp|mpeg|wav|ogg|mp4)$/i.test(key)) throw new Error('Invalid media reference');
    const { data, error } = await db().storage.from('v26-published-media').download(key);
    if (error || !data) throw new Error('Published media unavailable');
    const bytes = Buffer.from(await data.arrayBuffer());
    const extension = key.split('.').pop()!;
    const mime = extension === 'webp' ? 'image/webp' : ({ mpeg: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'audio/mp4' } as Record<string, string>)[extension];
    hydrated[slot] = `data:${mime};base64,${bytes.toString('base64')}`;
  }
  return validateInvitationContent({ ...raw, uploads: hydrated });
}

export async function publishInvitation(identity: Identity, id: string, unpublish = false) {
  const admin = db();
  let snapshot: unknown = null;
  let hash: string | null = null;
  if (!unpublish) {
    const row = await readInvitation(identity, id);
    if (!row.content) throw new Error('Save a draft before publishing');
    snapshot = await publicMedia(identity, validateInvitationContent(row.content), id);
    const serialized = JSON.stringify(snapshot);
    if (Buffer.byteLength(serialized) > 950_000) throw new Error('Published snapshot exceeds size limit');
    hash = `\\x${createHash('sha256').update(serialized).digest('hex')}`;
  }
  const { data, error } = await admin.rpc('v26_admin_publish_invitation', {
    p_actor: actor(identity), p_project: projectId(id), p_snapshot: snapshot, p_hash: hash, p_unpublish: unpublish,
  });
  if (error || !data?.[0]) throw new Error('Publication operation unavailable');
  return data[0];
}