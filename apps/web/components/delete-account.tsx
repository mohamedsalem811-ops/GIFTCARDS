'use client';
import type { BalanceView } from '@leptis/contracts';
import { CircleAlert, CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useEffect, useState } from 'react';
import { api, ApiFail, message } from '@/lib/api';
import { lyd } from '@/lib/format';
import { useShop } from './shop';

const lost = [
  'رقمك ينحذف من عندنا، وما عادش تقدر تدخل للحساب هذا.',
  'طلباتك وبطاقاتك وأكوادها ما عادش تقدر تفتحها. انسخ أي كود تحتاجه قبل.',
  'سجلات الطلبات والدفع نحتفظو بيها للمحاسبة، من غير حساب مربوط بيها.',
];

/** The same two steps as in the app: what will be lost, then a code sent to the account's own number. */
export function DeleteAccount() {
  const { open, verified, signedIn } = useShop();
  const [balance, setBalance] = useState<number | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [gone, setGone] = useState(false);

  // The page can be opened directly, so it asks who this browser is first.
  useEffect(() => { if (!gone) open().catch(e => setError(message(e))); }, [open, gone]);
  useEffect(() => { if (verified) api<BalanceView>('GET', '/balance').then(b => setBalance(b.minor), e => setError(message(e))); }, [verified]);

  const go = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code') ?? '').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).trim();
    setBusy(true); setError('');
    try {
      if (!sent) {
        setBalance((await api<{ balanceMinor: number }>('POST', '/account/delete/code')).balanceMinor);
        setSent(true);
      } else {
        await api('POST', '/account/delete', { code, balanceMinor: balance });
        setGone(true);
        signedIn(false);
      }
    } catch (err) {
      if (err instanceof ApiFail && err.code === 'BALANCE_CHANGED') { setBalance((err.details as { balanceMinor: number }).balanceMinor); setSent(false); }
      setError(err instanceof ApiFail && err.code === 'INVALID' ? 'الرمز 6 أرقام.' : message(err));
    }
    setBusy(false);
  };

  if (gone) return <div className="none"><CircleCheck size={38} /><b>انحذف حسابك</b><p>تقدر تشري كزائر، ولا تفتح حساب جديد بنفس الرقم في أي وقت.</p><Link href="/" className="btn">المتجر</Link></div>;
  if (verified === false) return <div className="none"><CircleAlert size={38} /><b>ما عندكش حساب مفتوح</b><p>ادخل برقمك من «حسابي» الأول.</p><Link href="/account#balance" className="btn">حسابي</Link></div>;
  if (balance === null && !error) return <p className="muted" style={{ padding: '60px 0', textAlign: 'center' }} aria-live="polite">لحظة…</p>;
  return (
    <form className="login fields" onSubmit={go} noValidate>
      <h2 style={{ fontSize: 22 }}>قبل ما تحذف حسابك</h2>
      <ul style={{ display: 'grid', gap: 10, paddingInlineStart: 20, listStyle: 'disc' }}>{lost.map(t => <li key={t}>{t}</li>)}</ul>
      {balance ? <div className="note alert" role="alert"><CircleAlert size={21} /><span>رصيدك {lyd(balance)} د.ل يضيع مع الحساب وما يرجعش. لو تبي تستعمله، اشري بيه بطاقة قبل.</span></div> : null}
      <p className="muted">الحذف نهائي وما يترجعش.</p>
      {sent && <div className="field"><label htmlFor="code">رمز التأكيد اللي وصلك في رسالة</label><input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus dir="ltr" style={{ textAlign: 'right' }} /></div>}
      {error && <p role="alert" className="accent small">{error}</p>}
      <button className="btn big inv" disabled={busy || balance === null}>{sent ? 'احذف حسابي نهائياً' : 'ابعثلي رمز التأكيد'}</button>
      <Link href="/account" className="btn line big">لا، خلّي حسابي</Link>
    </form>
  );
}
