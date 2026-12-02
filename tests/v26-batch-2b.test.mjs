import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Engine } from '../lib/cloud/v14-engine.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('V26 invite renderer uses digest resolver, active snapshot, escaped personalized name and no-store privacy headers', async () => {
  const route = await read('app/invite/[token]/route.ts');
  const resolver = await read('lib/v26-guests/server.ts');
  const sql = await read('supabase/migrations/202612040001_v26_content_publication.sql');
  assert.match(route, /resolvePublicGuest\(token\)/);
  assert.match(route, /content\.data\.guest = \{ id: 'invited-guest', name: guest\.name \}/);
  assert.match(route, /Cache-Control': 'private, no-store/);
  assert.match(resolver, /v26_public_resolve_guest/);
  assert.match(sql, /token\.revoked_at is null[\s\S]*guest\.status='active'[\s\S]*project\.status='published'/);
  assert.match(sql, /revision\.content_snapshot/);
  const name = '<script>alert(1)</script> & Tamu';
  const html = Engine.render({ templates: { 'secret-letter': '<html><head></head><body>{{guest}}</body></html>' }, assets: {}, shared: '', audioRuntime: '' }, {
    schemaVersion: 1, id: 'fictional', couple: { first: 'Nadia', second: 'Rizky' }, guest: { id: 'invited-guest', name }, city: 'Surabaya', country: 'Indonesia', timezone: 'Asia/Jakarta',
    events: { ceremony: { title: 'Akad', start: '2027-06-20T10:00:00+07:00', end: '2027-06-20T11:00:00+07:00', venue: 'Venue', location: 'City' }, reception: { title: 'Resepsi', start: '2027-06-20T18:00:00+07:00', end: '2027-06-20T21:00:00+07:00', venue: 'Venue', location: 'City' } },
    story: [0,1,2].map(i => ({ year: `${2021+i}`, text: `Story ${i}`, note: `Note ${i}` })), photos: { portrait: 'portrait.webp', walk: 'walk.webp', window: 'window.webp' },
  }, 'secret-letter');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; Tamu'));
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
});

test('WhatsApp and copied V26 URLs use V26 invite route; V25 RSVP route is not reused', async () => {
  const dashboard = await read('components/v26-guests/dashboard.tsx');
  const route = await read('app/invite/[token]/route.ts');
  assert.equal((dashboard.match(/\/invite\//g) || []).length, 2);
  assert.doesNotMatch(route, /amplop_submit_rsvp|lib\/guests\/server/);
});

test('media publication stores object references with separate private and public buckets and bounded media metadata', async () => {
  const content = await read('lib/v26-admin/content.ts');
  const migration = await read('supabase/migrations/202612040001_v26_content_publication.sql');
  assert.match(content, /v26-invitation-media/);
  assert.match(content, /v26-published-media/);
  assert.match(content, /Published snapshot exceeds size limit/);
  assert.match(migration, /v26-invitation-media','v26-invitation-media',false/);
  assert.match(migration, /v26-published-media','v26-published-media',true/);
  assert.match(migration, /byte_size<=2097152/);
  assert.match(migration, /v26_admin_register_media/);
  assert.match(migration, /octet_length\(p_snapshot::text\)>1000000/);
});

test('admin resend requires active mapped unverified client and keeps invite-only verification', async () => {
  const server = await read('lib/v26-admin/server.ts');
  const route = await read('app/api/v26/admin/onboarding/resend/route.ts');
  const sql = await read('supabase/migrations/202612040001_v26_content_publication.sql');
  assert.match(server, /email_confirmed_at/);
  assert.match(server, /shouldCreateUser: false/);
  assert.match(route, /identity\.kind !== 'admin'/);
  assert.match(sql, /v26_admin_resend_client_identity/);
  assert.match(sql, /membership\.status='active' and account\.status='active'/);
  assert.match(server, /email_confirm: false/); // Existing provisioning explicitly remains unconfirmed.
});

test('approved V26 RSVP is token-scoped, bounded, private and visible in rendered invites and client summary', async () => {
  const migration = await read('supabase/migrations/202612050001_v26_rsvp.sql');
  const route = await read('app/invite/[token]/route.ts');
  const endpoint = await read('app/api/v26/rsvp/route.ts');
  const dashboard = await read('components/v26-guests/dashboard.tsx');
  assert.match(migration, /attendance in \('attending','not_attending'\)/);
  assert.match(migration, /length\(message\)<=300/);
  assert.match(migration, /on conflict\(guest_id\) do update/);
  assert.match(migration, /t\.lookup_hmac_sha256=p_digest[\s\S]*t\.revoked_at is null[\s\S]*p\.status='published'/);
  assert.match(migration, /enable row level security[\s\S]*revoke all/);
  assert.match(endpoint, /submitPublicRsvp/);
  assert.match(route, /amplop-v26-rsvp/);
  assert.match(dashboard, /Konfirmasi kehadiran/);
});