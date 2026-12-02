import { readFile } from 'node:fs/promises';
import { Engine } from '../../../lib/cloud/v14-engine.mjs';
import { validatePublishedContent } from '../../../lib/v26-admin/content';
import { resolvePublicGuest } from '../../../lib/v26-guests/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};

async function bundle() {
  const source = await readFile(`${process.cwd()}/admin-studio/bundle-v14.js`, 'utf8');
  return JSON.parse(source.replace(/^const AMPlOP_V14_BUNDLE = /, '').replace(/;\s*$/, ''));
}

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const guest = await resolvePublicGuest(token);
    if (!guest) return new Response('Undangan tidak tersedia.', { status: 404, headers });
    const content = await validatePublishedContent(guest.snapshot);
    content.data.guest = { id: 'invited-guest', name: guest.name };
    const assets = await bundle();
    const html = Engine.render(assets, content.data, content.slug, content.settings, content.uploads, content.experience);
    const form = `<section id="amplop-v26-rsvp" aria-labelledby="amplop-rsvp-title"><h2 id="amplop-rsvp-title">Konfirmasi Kehadiran</h2><form><label><input type="radio" name="attendance" value="attending" required> Hadir</label><label><input type="radio" name="attendance" value="not_attending" required> Tidak hadir</label><label>Pesan (opsional)<textarea name="message" maxlength="300"></textarea></label><button type="submit">Kirim konfirmasi</button><p role="status" aria-live="polite"></p></form></section><script>(()=>{const f=document.querySelector('#amplop-v26-rsvp form'),s=f.querySelector('[role=status]');f.addEventListener('submit',async e=>{e.preventDefault();const a=f.elements.attendance.value,m=f.elements.message.value;s.textContent='Menyimpan…';try{const r=await fetch('/api/v26/rsvp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:${JSON.stringify(token)},attendance:a,message:m})});if(!r.ok)throw Error();s.textContent='Konfirmasi tersimpan.'}catch{s.textContent='Konfirmasi tidak tersedia. Periksa tautan atau coba lagi.'}})})()</script>`;
    const integrated = html.replace('</body>', `${form}</body>`);
    return new Response(integrated, { status: 200, headers });
  } catch {
    return new Response('Undangan tidak tersedia.', { status: 404, headers });
  }
}