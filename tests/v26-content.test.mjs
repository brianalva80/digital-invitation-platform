import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Engine, Typography } from '../lib/cloud/v14-engine.mjs';
import { validateDraft } from '../lib/cloud/draft.mjs';
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const project = slug => ({ data: { schemaVersion: 1, id: 'fictional', couple: { first: '<Nadia>', second: 'Rizky' }, guest: { id: 'preview', name: 'Tamu & Sahabat' }, city: 'Surabaya', country: 'Indonesia', timezone: 'Asia/Jakarta', events: { ceremony: { title: 'Akad', start: '2027-06-20T10:00:00+07:00', end: '2027-06-20T11:00:00+07:00', venue: 'Venue', location: 'Surabaya' }, reception: { title: 'Resepsi', start: '2027-06-20T18:00:00+07:00', end: '2027-06-20T21:00:00+07:00', venue: 'Venue', location: 'Surabaya' } }, story: [0,1,2].map(n=>({year:String(2021+n),text:`Story ${n}`,note:`Note ${n}`})), photos: {portrait:'portrait.webp',walk:'walk.webp',window:'window.webp'} }, slug, settings:{}, uploads:{}, mode:'mobile', experience:{fonts:{},music:{track:'none',volume:.35,onOpen:false,upload:'',filename:''}} });

test('canonical invitation validation accepts each approved V14 design and rejects executable or malformed data', () => {
 for (const slug of Object.keys(Engine.variants)) assert.equal(validateDraft(project(slug)).slug, slug);
 const hostile=project('secret-letter'); hostile.untrusted='<script>alert(1)</script>'; assert.throws(()=>validateDraft(hostile));
 const malformed=project('secret-letter'); malformed.data.couple.first='<script>'; // markup is text and must render escaped
 const html=Engine.render({templates:Object.fromEntries(Object.keys(Engine.variants).map(slug=>[slug,'<html><head></head><body>{{first}} {{guest}}</body></html>'])),assets:{},shared:'',audioRuntime:''},malformed.data,malformed.slug,{}, {},{});
 assert.match(html,/&lt;script&gt;/); assert.doesNotMatch(html,/<script>alert/);
});

test('Batch 2A migration stores private drafts and immutable revisions through admin-only audited RPCs', async () => {
 const sql=await read('supabase/migrations/202612040001_v26_content_publication.sql');
 for(const text of ['v26_invitation_drafts','v26_admin_save_invitation','v26_admin_read_invitation','v26_admin_publish_invitation','for update','Revision conflict','v26_published_revisions','admin.invitation.republish','admin.invitation.unpublish','content_sha256','revoke all','to service_role']) assert.ok(sql.includes(text),text);
 assert.match(sql,/enable row level security/); assert.match(sql,/published_revisions[\s\S]*insert into public\.v26_published_revisions/);
});

test('protected operations bind actor to verified admin identity and preview is private no-store', async () => {
 for(const file of ['app/api/v26/admin/projects/[id]/content/route.ts','app/api/v26/admin/projects/[id]/preview/route.ts','app/api/v26/admin/projects/[id]/publication/route.ts']) { const route=await read(file); assert.match(route,/currentIdentity\(\)/); assert.match(route,/identity\.kind !== 'admin'/); }
 const preview=await read('app/api/v26/admin/projects/[id]/preview/route.ts'); assert.match(preview,/private, no-store/); assert.match(preview,/frame-ancestors 'self'/);
 const service=await read('lib/v26-admin/content.ts'); for(const term of ['validateDraft','Engine.render','createHash','v26_admin_save_invitation','v26_admin_publish_invitation','RSVP unavailable']) assert.ok(service.includes(term),term);
 const ui=await read('components/v26-admin/dashboard.tsx'); for(const term of ['Pratinjau privat','Terbitkan revisi','Batalkan publikasi','type="file"','amplop-project-backup-v1']) assert.ok(ui.includes(term),term);
});