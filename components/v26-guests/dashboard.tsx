'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

type Guest = { guest_id: string; display_name: string; whatsapp_number: string | null; status: string; row_version: number; created_at: string; distribution_status: string; sent_at: string | null };
type GuestForm = { name: string; phone: string };
const empty: GuestForm = { name: '', phone: '' };

async function api(url: string, init?: RequestInit) {
  const response = await fetch(url, { ...init, headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers }, cache: 'no-store' });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error === 'Quota exhausted' ? 'Kuota tamu sudah habis.' : body.error === 'Invalid input' ? 'Periksa nama dan nomor WhatsApp.' : 'Layanan tamu sementara tidak tersedia.');
  return body;
}

export function GuestDashboard() {
  const [guests, setGuests] = useState<Guest[]>([]);
  const [quota, setQuota] = useState<{ granted_slots:number; issued_slots:number; remaining_slots:number; active_guests:number; sent_guests:number; unsent_guests:number } | null>(null);
  const [rsvp, setRsvp] = useState<{ attending:number; not_attending:number; no_response:number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<GuestForm>(empty);
  const [token, setToken] = useState<{ id: string; value: string } | null>(null);

  const reload = useCallback(async () => {
    setLoading(true); setError('');
    try { const [result,summary] = await Promise.all([api('/api/v26/client/guests'),api('/api/v26/client/project')]); setGuests(Array.isArray(result.guests) ? result.guests : []); setQuota(summary.project); setRsvp(summary.rsvp); }
    catch (e) { setError(e instanceof Error ? e.message : 'Daftar tamu tidak dapat dimuat.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const visible = useMemo(() => guests.filter(g => (filter === 'all' || (filter === 'sent' ? g.distribution_status === 'sent' : g.distribution_status !== 'sent')) && `${g.display_name} ${g.whatsapp_number ?? ''}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())), [guests, filter, search]);
  const edit = (guest?: Guest) => { setEditing(guest?.guest_id ?? 'new'); setForm(guest ? { name: guest.display_name, phone: guest.whatsapp_number ?? '' } : empty); setError(''); setNotice(''); };

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const phone = form.phone.trim();
      if (phone && !/^\+[1-9][0-9]{1,14}$/.test(phone)) throw new Error('Gunakan format nomor internasional, misalnya +628123456789.');
      if (editing === 'new') {
        const result = await api('/api/v26/client/guests', { method: 'POST', body: JSON.stringify({ name: form.name, phone: phone || null }) });
        setNotice('Tamu ditambahkan. Salin tautan sekarang untuk menyimpannya.');
        if (typeof result.token === 'string') setToken({ id: result.guestId, value: result.token });
      } else {
        const guest = guests.find(g => g.guest_id === editing);
        if (!guest) throw new Error('Data tamu perlu dimuat ulang.');
        await api(`/api/v26/client/guests/${encodeURIComponent(editing!)}`, { method: 'PATCH', body: JSON.stringify({ name: form.name, phone: phone || null, version: guest.row_version }) });
        setNotice('Perubahan tamu tersimpan.');
      }
      setEditing(null); setForm(empty); await reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'Perubahan tidak dapat disimpan.'); }
    finally { setBusy(false); }
  }

  async function mutate(guest: Guest, action: 'sent' | 'revoke' | 'token') {
    setBusy(true); setError(''); setNotice('');
    try {
      if (action === 'sent') { await api(`/api/v26/client/guests/${encodeURIComponent(guest.guest_id)}/sent`, { method: 'POST', body: JSON.stringify({ sent: guest.distribution_status !== 'sent' }) }); setNotice(guest.distribution_status === 'sent' ? 'Status manual diubah menjadi belum dikirim.' : 'Status pengiriman dikonfirmasi secara manual.'); await reload(); }
      if (action === 'revoke') { if (!window.confirm(`Cabut tautan untuk ${guest.display_name}? Kuota yang sudah digunakan tidak akan kembali.`)) return; await api(`/api/v26/client/guests/${encodeURIComponent(guest.guest_id)}`, { method: 'DELETE' }); setNotice('Tautan dicabut. Slot kuota tetap terpakai.'); await reload(); }
      if (action === 'token') { const result = await api(`/api/v26/client/guests/${encodeURIComponent(guest.guest_id)}/token`, { method: 'POST' }); setToken({ id: guest.guest_id, value: result.token }); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Permintaan tidak dapat diproses.'); }
    finally { setBusy(false); }
  }

  const inviteUrl = token && typeof window !== 'undefined' ? `${window.location.origin}/invite/${encodeURIComponent(token.value)}` : '';
  const copy = async () => { try { await navigator.clipboard.writeText(inviteUrl); setNotice('Tautan undangan disalin.'); } catch { setError('Penyalinan otomatis gagal. Pilih dan salin tautan pada kolom.'); } };
  const share = (guest: Guest) => { void (async () => { try { let current = token?.id === guest.guest_id ? token.value : ''; if (!current) current = (await api(`/api/v26/client/guests/${encodeURIComponent(guest.guest_id)}/token`, { method: 'POST' })).token; const url = `${window.location.origin}/invite/${encodeURIComponent(current)}`; const message = `Kepada ${guest.display_name}, kami mengundang Anda. ${url}`; window.open(`https://wa.me/${(guest.whatsapp_number ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer'); } catch (e) { setError(e instanceof Error ? e.message : 'Tautan tidak tersedia.'); } })(); };

  return <section className="v26-dashboard" aria-busy={loading || busy}>
    <div className="v26-quota-summary"><strong>Kuota tamu</strong><span>{quota ? `${quota.issued_slots} terpakai dari ${quota.granted_slots} · ${quota.remaining_slots} tersisa` : loading ? 'Memuat kuota…' : 'Ringkasan kuota tidak tersedia'}</span><small>{quota ? `${quota.active_guests} tamu aktif · ${quota.sent_guests} dikonfirmasi manual · ${quota.unsent_guests} belum dikonfirmasi` : 'Penambahan tamu tetap diperiksa secara atomik oleh server.'}</small></div>
    <div className="v26-quota-summary"><strong>Konfirmasi kehadiran</strong><span>{rsvp ? `${rsvp.attending} hadir · ${rsvp.not_attending} tidak hadir` : 'Ringkasan belum tersedia'}</span><small>{rsvp ? `${rsvp.no_response} belum merespons. Statistik menghitung undangan yang merespons.` : 'Data hanya tersedia bagi anggota proyek yang berwenang.'}</small></div>
    <div className="v26-dashboard-toolbar"><label className="v26-search">Cari tamu<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Nama atau nomor" /></label><label>Status<select value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Semua</option><option value="unsent">Belum dikonfirmasi</option><option value="sent">Dikonfirmasi manual</option></select></label><button className="button primary" onClick={() => edit()} disabled={busy}>Tambah tamu</button></div>
    {error && <p className="v26-alert error" role="alert">{error}</p>}{notice && <p className="v26-alert success" role="status">{notice}</p>}
    {editing && <form className="v26-guest-form" onSubmit={submit}><h2>{editing === 'new' ? 'Tamu baru' : 'Ubah data tamu'}</h2><label>Nama tamu<input autoFocus required maxLength={160} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label><label>WhatsApp (opsional)<input inputMode="tel" placeholder="+628123456789" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></label><div className="v26-actions"><button className="button primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</button><button type="button" className="button" onClick={() => setEditing(null)} disabled={busy}>Batal</button></div></form>}
    {token && <aside className="v26-token-panel"><strong>Tautan pribadi tersedia</strong><input aria-label="Tautan undangan" readOnly value={inviteUrl} onFocus={e => e.currentTarget.select()} /><button className="button" onClick={() => void copy()}>Salin tautan</button><button className="button" onClick={() => setToken(null)}>Tutup</button><small>Tautan ini adalah akses bearer. Bagikan hanya kepada penerima yang dituju.</small></aside>}
    {loading ? <p className="v26-state" role="status">Memuat daftar tamu…</p> : visible.length === 0 ? <div className="v26-state"><h2>{guests.length ? 'Tidak ada hasil' : 'Belum ada tamu'}</h2><p>{guests.length ? 'Ubah pencarian atau filter.' : 'Tambahkan tamu untuk memulai daftar undangan.'}</p></div> : <div className="v26-guest-list">{visible.map(guest => <article className="v26-guest-card" key={guest.guest_id}><div className="v26-guest-info"><h2>{guest.display_name}</h2><p>{guest.whatsapp_number || 'Nomor WhatsApp belum ditambahkan'}</p><span className="v26-status">{guest.distribution_status === 'sent' ? 'Dikonfirmasi manual' : 'Belum dikonfirmasi'}</span></div><div className="v26-actions"><button className="button" onClick={() => edit(guest)} disabled={busy}>Ubah</button><button className="button" onClick={() => void mutate(guest, 'token')} disabled={busy}>Tautan</button>{guest.whatsapp_number && <button className="button" onClick={() => share(guest)} disabled={busy}>WhatsApp</button>}<button className="button" onClick={() => void mutate(guest, 'sent')} disabled={busy}>{guest.distribution_status === 'sent' ? 'Batalkan status' : 'Tandai terkirim'}</button><button className="button danger" onClick={() => void mutate(guest, 'revoke')} disabled={busy}>Cabut tautan</button></div></article>)}</div>}
    <p className="v26-footnote">Status pengiriman dicatat manual; tidak tersedia pelacakan pengiriman atau pembacaan otomatis. Slot kuota tetap terpakai setelah tautan dicabut.</p>
  </section>;
}