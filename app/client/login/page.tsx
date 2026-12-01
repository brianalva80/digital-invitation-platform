'use client';

import { useState, type FormEvent } from 'react';

export default function ClientLogin() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/v26/auth/magic-link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      const result = await response.json();
      setMessage(response.ok ? 'Jika email terdaftar dan aksesnya aktif, tautan login akan dikirim.' : result.error ?? 'Permintaan tidak dapat diproses.');
    } catch { setMessage('Permintaan tidak dapat diproses. Coba lagi.'); }
    finally { setBusy(false); }
  }
  return <main className="shell account"><a href="/">← AMPLOP</a><p className="eyebrow">CLIENT ACCESS</p><h1>Masuk ke dashboard</h1><p>Gunakan email yang telah diundang untuk menerima tautan login.</p><form onSubmit={submit}><label htmlFor="client-email">Email</label><input id="client-email" type="email" autoComplete="email" maxLength={254} required value={email} onChange={event => setEmail(event.target.value)} /><button type="submit" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim tautan login'}</button></form><p role="status" aria-live="polite">{message}</p></main>;
}