'use client';
import { type FormEvent, useState } from 'react';
import { api, ApiFail, message } from '@/lib/api';
import { useShop } from './shop';

/** Sign in with a code sent to the phone. What this browser bought as a guest moves to the account. */
export function Login({ done, note }: { done?: () => void; note?: string }) {
  const { open, signedIn } = useShop();
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code') ?? '').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).trim();
    setBusy(true); setError('');
    try {
      if (!sent) { await api('POST', '/session/code', { phone }); setSent(true); } else {
        await open();
        await api('POST', '/session/verify', { phone, code });
        signedIn(true);
        done?.();
      }
    } catch (err) {
      setError(err instanceof ApiFail && err.code === 'INVALID' ? (sent ? 'الرمز 6 أرقام.' : 'اكتب رقم ليبي صحيح، مثلاً 0912345678.') : message(err));
    }
    setBusy(false);
  };
  return (
    <form className="login fields" onSubmit={send} noValidate>
      {note && <p className="muted">{note}</p>}
      {sent ? (
        <div className="field" key="code"><label htmlFor="code">الرمز اللي وصلك على <bdi>{phone}</bdi></label><input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus aria-invalid={Boolean(error)} /></div>
      ) : (
        <div className="field" key="phone"><label htmlFor="login">رقم التليفون</label><input id="login" type="tel" autoComplete="tel" placeholder="09X XXXXXXX" value={phone} onChange={e => setPhone(e.target.value)} aria-invalid={Boolean(error)} /></div>
      )}
      {error && <p role="alert" className="accent small">{error}</p>}
      <button className="btn big" disabled={busy}>{sent ? 'ادخل' : 'ابعثلي الرمز'}</button>
      {sent && <button type="button" className="accent" style={{ padding: 10, textAlign: 'center' }} onClick={() => { setSent(false); setError(''); }}>بدّل الرقم ولا اطلب رمز جديد</button>}
    </form>
  );
}
