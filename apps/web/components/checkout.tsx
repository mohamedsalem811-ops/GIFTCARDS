'use client';
import type { BalanceView, OrderView, PaymentMethodsView } from '@leptis/contracts';
import { ArrowRight, CircleAlert, Clock, Gift, Lock, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type CSSProperties, type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { api, ApiFail, message } from '@/lib/api';
import { face, lyd, region } from '@/lib/format';
import { logoSize } from '@/lib/logos';
import { ThemeButton } from './bits';
import { useShop } from './shop';
import { CardImg, Logo, Mark, Where } from './ui';

export interface Line {
  variantId: string; slug: string; name: string; region: string; imageKey: string | null; currency: string; faceMinor: number; quantity: number; unitMinor: number | null;
}

export function Opening({ url }: { url: string | null }) {
  return (
    <div className="veil"><div className="dialog" role="dialog" aria-modal="true" aria-label="نفتحو في صفحة الدفع">
      <div className="ringed" aria-hidden="true">
        <svg viewBox="0 0 92 92" fill="none" strokeWidth="4" strokeLinecap="round"><circle cx="46" cy="46" r="43" stroke="var(--l)" /><path d="M46 3a43 43 0 0 1 43 43" stroke="#FF6B35" /></svg><Mark size={40} />
      </div>
      <div role="status"><b style={{ fontSize: 21, fontWeight: 700 }}>نفتحو في صفحة الدفع</b><p className="muted" style={{ marginTop: 4 }}>اختار طريقتك غادي وكمّل الدفع، وبعدها ترجع لنا بروحك.</p></div>
      {url && <a href={url} className="accent" style={{ display: 'inline-block', marginTop: 10, padding: '12px 16px' }}>ما انفتحتش؟ اضغط هنا</a>}
    </div></div>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return <div className="field"><label htmlFor={id}>{label}</label>{children}{error && <small id={`${id}-e`} role="alert">{error}</small>}</div>;
}

const problems: Record<string, string> = {
  firstName: 'اكتب اسمك، حرفين على الأقل.', lastName: 'اكتب لقبك، حرفين على الأقل.', phone: 'اكتب رقم ليبي صحيح، مثلاً 0912345678.', 'gift.phone': 'اكتب رقم ليبي صحيح، مثلاً 0912345678.', 'gift.message': 'الرسالة طويلة، 200 حرف وبس.',
};

export function Checkout({ now, pay }: { now: Line | null; pay: PaymentMethodsView }) {
  const { cart, open, verified, reload } = useShop();
  const router = useRouter();
  const lines: Line[] | null = now ? [now] : (cart?.items ?? null);
  const total = lines?.every(l => l.unitMinor !== null) ? lines.reduce((s, l) => s + l.unitMinor! * l.quantity, 0) : null;
  const [way, setWay] = useState<'EZONE' | 'BALANCE'>('EZONE');
  const [gift, setGift] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [going, setGoing] = useState<{ url: string | null } | null>(null);
  // The same details give the same order, however many times the button is pressed.
  const key = useRef({ body: '', id: '' });

  useEffect(() => { open().catch(() => {}); }, [open]);
  useEffect(() => { if (verified) api<BalanceView>('GET', '/balance').then(b => setBalance(b.minor), () => {}); }, [verified]);
  useEffect(() => {
    // Back from the payment page: the browser shows this page as it was left.
    const back = (e: PageTransitionEvent) => { if (e.persisted) setGoing(null); };
    addEventListener('pageshow', back);
    return () => removeEventListener('pageshow', back);
  }, []);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!lines || total === null || going) return;
    const f = new FormData(e.currentTarget);
    const text = (n: string) => String(f.get(n) ?? '').trim();
    const body = {
      items: lines.map(l => ({ variantId: l.variantId, faceMinor: l.faceMinor, quantity: l.quantity })), firstName: text('firstName'), lastName: text('lastName'), phone: text('phone'),
      ...(gift ? { gift: { phone: text('gift.phone'), ...(text('gift.message') ? { message: text('gift.message') } : {}) } } : {}), expectedTotalMinor: total,
    };
    setErrors({}); setError(''); setGoing({ url: null });
    try {
      await open();
      const same = JSON.stringify(body);
      if (key.current.body !== same) key.current = { body: same, id: crypto.randomUUID() };
      const order = await api<OrderView>('POST', '/orders', body, { 'idempotency-key': key.current.id });
      const r = await api<{ state: 'REDIRECT'; url: string } | { state: 'PAID' }>('POST', `/orders/${order.id}/payments`, { method: way });
      if (r.state === 'PAID') { void reload(); router.push(`/orders/${order.id}`); return; }
      setGoing({ url: r.url });
      location.assign(r.url);
    } catch (err) {
      setGoing(null);
      if (err instanceof ApiFail && err.code === 'INVALID') {
        const fields = Object.fromEntries((err.details as { field: string }[]).map(d => [d.field, problems[d.field] ?? '']));
        setErrors(fields);
        document.getElementById(Object.keys(fields)[0] ?? '')?.focus();
        if (!Object.values(fields).some(Boolean)) setError(message(null));
        return;
      }
      if (err instanceof ApiFail && (err.code === 'PRICE_CHANGED' || err.code === 'IDEMPOTENCY_CONFLICT')) {
        key.current = { body: '', id: '' };
        setError('السعر تبدّل توّا. راجع الإجمالي الجديد واضغط مرة ثانية.');
        if (now) router.refresh(); else void reload();
        return;
      }
      if (err instanceof ApiFail && err.code === 'ITEM_UNAVAILABLE' && !now) void reload();
      setError(message(err));
    }
  };

  const input = (name: string, props: object) => (
    <input id={name} name={name} required aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${name}-e` : undefined} {...props} />
  );
  const enough = balance !== null && total !== null && balance >= total;
  const accounts = [...new Set(lines?.map(l => region(l.region).account).filter(Boolean))];
  const back = now ? `/cards/${now.slug}` : '/cart';
  if (lines?.length === 0) return <main className="none" style={{ paddingTop: 120 }}><b style={{ marginBottom: 18 }}>ما فيش بطاقة تدفعها</b><Link href="/cards" className="btn">تسوّق البطاقات</Link></main>;
  return (
    <form className="co" onSubmit={submit} noValidate>
      <header className="bar phone"><Link href={back} aria-label="رجوع" className="icon"><ArrowRight size={23} /></Link><b>الدفع</b><ThemeButton /></header>
      <main className="co-main"><div>
        <div className="row desk" style={{ gap: 16, marginBottom: 30 }}><Link href={back} aria-label="رجوع" className="back"><ArrowRight size={21} /></Link><Logo size={34} /><span className="push"><ThemeButton /></span><span className="row muted" style={{ gap: 8, fontSize: 15 }}><Lock size={18} />دفع آمن</span></div>
        <h1 style={{ marginBottom: 18 }} className="desk">بياناتك</h1>
        <div className="fields">
          <div className="two">
            <Field id="firstName" label="الاسم" error={errors.firstName}>{input('firstName', { autoComplete: 'given-name', maxLength: 40 })}</Field>
            <Field id="lastName" label="اللقب" error={errors.lastName}>{input('lastName', { autoComplete: 'family-name', maxLength: 40 })}</Field>
          </div>
          <Field id="phone" label="رقم التليفون" error={errors.phone}>{input('phone', { type: 'tel', autoComplete: 'tel', placeholder: '09X XXXXXXX', maxLength: 40 })}</Field>
          <button type="button" role="switch" aria-checked={gift} className="switch" onClick={() => setGift(!gift)}><Gift size={22} /><span className="grow"><b>ابعثها هدية</b><br /><span className="small muted">نوصلو الكود لشخص ثاني باسمك</span></span><i /></button>
          {gift && (
            <div className="fields" style={{ animation: 'rise .2s var(--ease)' }}>
              <Field id="gift.phone" label="رقم تليفونه" error={errors['gift.phone']}>{input('gift.phone', { type: 'tel', placeholder: '09X XXXXXXX', maxLength: 40 })}</Field>
              <Field id="gift.message" label="رسالة منك، لو تبي" error={errors['gift.message']}><textarea id="gift.message" name="gift.message" maxLength={200} /></Field>
            </div>
          )}
        </div>
        <h2 id="way" style={{ margin: '32px 0 16px' }}>طريقة الدفع</h2>
        <div role="radiogroup" aria-labelledby="way" style={{ display: 'grid', gap: 10 }}>
          <button type="button" role="radio" aria-checked={way === 'EZONE'} className="way" disabled={!pay.ezone.available} onClick={() => setWay('EZONE')}>
            <span className="way-head"><span className="dot" /><span className="grow"><b>بطاقتك المصرفية ولا محفظتك</b><br /><span className="small muted">{pay.ezone.available ? 'تختار طريقتك في صفحة الدفع الآمنة' : 'واقفة توّا، ترجع بعد شوية'}</span></span></span>
            {pay.ezone.available && (
              <span className="logos">
                {pay.ezone.logos.map(l => { const s = logoSize(l.key); return s && <span key={l.key}><img src={`/pay/${l.key}.webp`} alt={l.name} {...s} style={{ '--w': s.width } as CSSProperties} /></span>; })}
              </span>
            )}
          </button>
          <button type="button" role="radio" aria-checked={way === 'BALANCE'} className="way" disabled={!enough} onClick={() => setWay('BALANCE')}>
            <span className="way-head"><span className="dot" /><span className="grow"><b>رصيد ليبتس كارد</b><br /><span className="small muted">
              {!verified || balance === null ? 'للي عنده حساب ورصيد' : enough ? `رصيدك ${lyd(balance)} د.ل` : `رصيدك ${lyd(balance)} د.ل، ناقصك ${lyd((total ?? 0) - balance)} د.ل`}
            </span></span><Wallet size={26} /></span>
          </button>
        </div>
        {error && <div className="note alert" role="alert" style={{ marginTop: 16 }}><CircleAlert size={21} /><span>{error}</span></div>}
        <div className="co-pay" style={{ marginTop: 26 }}>
          <div className="between phone sum" style={{ fontSize: 20, marginBottom: 12 }}><span>الإجمالي</span><span>{total === null ? '—' : `${lyd(total)} د.ل`}</span></div>
          <button className="btn big" disabled={total === null || (way === 'EZONE' && !pay.ezone.available)}>{total === null ? (lines ? 'في بطاقة كمّلت' : 'لحظة…') : `ادفع ${lyd(total)} د.ل`}</button>
        </div>
        <p className="muted small" style={{ marginTop: 14 }}>بالضغط على الدفع توافق على <Link href="/terms" style={{ textDecoration: 'underline' }}>الشروط</Link>{accounts.length > 0 && `، وتأكد إن حسابك ${accounts.join(' و')}`}.</p>
      </div></main>
      <aside className="co-side" aria-label="ملخص الطلب"><div>
        <h2>طلبك</h2>
        <div className="minis">{lines?.map(l => (
          <div key={l.variantId + l.faceMinor} className="mini">
            <CardImg k={l.imageKey} name={l.name} eager />
            <div className="grow"><b>بطاقة {l.name}</b><div className="where muted" style={{ fontSize: 15 }}><bdi>{face(l.faceMinor, l.currency)}</bdi><Where code={l.region} /></div><div className="muted small">{l.quantity > 1 && `العدد ${l.quantity}`}</div></div>
            <b className="nw">{l.unitMinor === null ? 'كمّلت' : `${lyd(l.unitMinor * l.quantity)} د.ل`}</b>
          </div>
        ))}</div>
        {total !== null && (
          <div className="rows"><div className="between"><span>المجموع</span><span>{lyd(total)} د.ل</span></div><div className="between"><span>رسوم إضافية</span><span>0.00 د.ل</span></div><div className="between sum" style={{ marginTop: 8 }}><span>الإجمالي</span><span>{lyd(total)} د.ل</span></div></div>
        )}
        <div className="note" style={{ marginTop: 26 }}><Clock size={20} /><span>السعر محجوز لك 10 دقائق لما تبدا الدفع، حتى لو تغيّر سعر الدولار.</span></div>
      </div></aside>
      {going && <Opening url={going.url} />}
    </form>
  );
}
