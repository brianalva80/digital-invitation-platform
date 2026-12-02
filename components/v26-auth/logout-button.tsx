'use client';

import { useRef, useState } from 'react';

export function LogoutButton() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  async function logout() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/v26/auth/logout', {
        method: 'POST',
        mode: 'cors',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Logout gagal. Silakan coba lagi.');
      const result: unknown = await response.json();
      if (!result || typeof result !== 'object' || !('success' in result) || result.success !== true) {
        throw new Error('Logout gagal. Silakan coba lagi.');
      }
      window.location.assign('/client/login');
    } catch {
      submitting.current = false;
      setBusy(false);
      setError('Logout gagal. Silakan coba lagi.');
    }
  }

  return <div>
    <button type="button" onClick={logout} disabled={busy}>Keluar</button>
    {error ? <p role="alert">{error}</p> : null}
  </div>;
}