'use client';
import type { CardView, OrderView } from '@leptis/contracts';
import { ChevronDown, CircleAlert, Clock, Copy, Eye, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiFail, message } from '@/lib/api';
import { face, lyd, region } from '@/lib/format';
import { SupportLink } from './bits';
import { Opening } from './checkout';
import { Login } from './login';
import { useShop } from './shop';
import { CardImg, Steps, Tick, Where } from './ui';

const labels: Record<string, string> = { code: 'الكود', pin: 'الرقم السري', serial: 'الرقم التسلسلي' };

/** One card. The code is asked for only when the customer opens it, and is never kept in the browser. */
export function Code({ orderId, item }: { orderId: string; item: CardView }) {
  const [secret, setSecret] = useState<Record<string, string> | null>(null);
  const [state, setState] = useState<'' | 'busy' | 'copied'>('');
  const [error, setError] = useState('');
  const main = secret ? (secret.code ?? Object.values(secret)[0] ?? '') : '';
  const extra = Object.entries(secret ?? {}).filter(([, v]) => v !== main);
  const act = async () => {
    setError('');
    if (secret) {
      try { await navigator.clipboard.writeText(main); setState('copied'); } catch { setError('ما قدرناش ننسخوه. اضغط على الكود مطوّلاً وانسخه.'); }
      return;
    }
    setState('busy');
    try { setSecret(await api<Record<string, string>>('POST', `/orders/${orderId}/items/${item.id}/reveal`)); } catch (e) { setError(message(e)); }
    setState('');
  };
  const place = region(item.region);
  return (
    <section className="panel code-box">
      <div className={`flip ${secret ? 'open' : ''}`}><div>
        <CardImg k={item.imageKey} name={item.name} eager />
        <div className="face" aria-hidden={!secret}>
          <span className="between"><b dir="ltr">{item.name}</b><bdi>{face(item.faceMinor, item.currency)}</bdi></span>
          <span className="code">{main}</span>
          <span className="small">{place.account ? `حساب ${place.account} بس` : 'أي منطقة'}</span>
        </div>
      </div></div>
      <div className="txt">
        <b style={{ fontSize: 22, fontWeight: 700 }}>بطاقة {item.name}</b>
        <div className="where muted" style={{ display: 'flex', marginBottom: 18 }}><bdi>{face(item.faceMinor, item.currency)}</bdi><Where code={item.region} size={18} /></div>
        {item.status === 'DELIVERED' ? (
          <>
            {extra.map(([k, v]) => <p key={k} className="between" style={{ marginBottom: 10 }}><span className="muted">{labels[k] ?? k}</span><b dir="ltr" style={{ userSelect: 'all' }}>{v}</b></p>)}
            <button type="button" className="btn big" disabled={state === 'busy'} onClick={act}>{secret ? <Copy size={21} /> : <Eye size={22} />}<span aria-live="polite">{!secret ? 'اكشف الكود' : state === 'copied' ? 'تم النسخ' : 'انسخ الكود'}</span></button>
          </>
        ) : item.status === 'REFUND_PENDING' || item.status === 'REFUNDED' ? (
          <p className="row muted"><Undo2 size={19} />{item.status === 'REFUNDED' ? 'رجعت فلوسها لرصيدك' : 'ما قدرناش نوفروها، وفلوسها ترجع لك'}</p>
        ) : (
          <p className="row accent" role="status"><Clock size={19} />نجهزو فيها توّا…</p>
        )}
        {error && <p role="alert" className="accent small" style={{ marginTop: 10 }}>{error}</p>}
      </div>
    </section>
  );
}

export function Order({ id }: { id: string }) {
  const { verified, open } = useShop();
  const [o, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState('');
  const [login, setLogin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [going, setGoing] = useState<{ url: string | null } | null>(null);
  const load = useCallback(async () => { const v = await api<OrderView>('GET', `/orders/${id}`); setOrder(v); return v; }, [id]);

  useEffect(() => { open().catch(() => {}); }, [open]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, stop = false, n = 0;
    const loop = async () => {
      let again = true;
      try { again = (await load()).status === 'PROCESSING'; setError(''); } catch (e) {
        if (e instanceof ApiFail && [400, 401, 404].includes(e.status)) { again = false; setError('ما لقيناش الطلب هذا في حسابك. افتحه من نفس المتصفح اللي طلبت منه، ولا ادخل برقمك.'); }
      }
      if (!stop && again) timer = setTimeout(loop, n++ < 20 ? 1500 : 8000);
    };
    void loop();
    return () => { stop = true; clearTimeout(timer); };
  }, [load]);

  const refund = async (destination: 'BALANCE' | 'GATEWAY') => {
    setLogin(false);
    setBusy(true); setError('');
    try { await api('POST', `/orders/${id}/refund`, { destination }); await load(); } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  const pay = async () => {
    setError(''); setGoing({ url: null });
    try {
      const r = await api<{ url: string }>('POST', `/orders/${id}/payments`, { method: 'EZONE' });
      setGoing({ url: r.url });
      location.assign(r.url);
    } catch (e) {
      setGoing(null);
      setError(e instanceof ApiFail && e.code === 'PRICE_CHANGED' ? 'السعر تبدّل من وقت طلبت. اطلب البطاقة من جديد بالسعر الجديد.' : message(e));
    }
  };

  if (!o) return error ? <div className="none"><CircleAlert size={38} /><b>الطلب مش هنا</b><p>{error}</p><Link href="/account" className="btn">حسابي</Link></div> : <p className="muted" style={{ padding: '60px 0' }}>لحظة…</p>;
  const delivered = o.items.filter(i => i.status === 'DELIVERED').length;
  const one = o.items.length === 1;
  const title = o.status === 'AWAITING_PAYMENT' || o.status === 'EXPIRED' ? 'الطلب هذا مازال ما اندفعش'
    : o.status === 'NEEDS_REVIEW' ? 'نراجعو في دفعتك' : o.status === 'PROCESSING' ? 'تم الدفع، ونجهزو في بطاقتك'
    : delivered === 0 ? 'ما قدرناش نوفرو البطاقة' : one ? 'تم الدفع، وبطاقتك جاهزة' : 'تم الدفع، وبطاقاتك جاهزة';
  const brands = [...new Map(o.items.filter(i => i.status !== 'REFUNDED' && i.status !== 'REFUND_PENDING').map(i => [i.name, i])).values()];
  const unpaid = o.status === 'AWAITING_PAYMENT' || o.status === 'EXPIRED';
  return (
    <>
      <div className="row" style={{ gap: 16 }}>
        {delivered > 0 && o.status === 'COMPLETED' ? <Tick size={50} /> : o.status === 'COMPLETED' ? <CircleAlert size={44} className="accent" /> : <Clock size={44} className="accent" />}
        <div><h1 className="title">{title}</h1><p className="muted">طلب <bdi>{o.number}</bdi>{delivered > 0 && '، محفوظ في «بطاقاتي»'}</p></div>
      </div>
      {error && <div className="note alert" role="alert" style={{ marginTop: 16 }}><CircleAlert size={21} /><span>{error}</span></div>}
      {o.status === 'NEEDS_REVIEW' && <div className="note" style={{ marginTop: 16 }}><CircleAlert size={21} /><span>المبلغ اللي وصلنا مش نفس مبلغ الطلب. نراجعوه ونتواصلو معاك، وما تدفعش مرة ثانية.</span></div>}
      <div className="order">
        <div className="codes">
          {o.refund.chooseMinor > 0 && (
            <section className="panel">
              <h2 style={{ fontSize: 20 }}>عندك {lyd(o.refund.chooseMinor)} د.ل ترجع لك</h2>
              <p className="muted" style={{ margin: '4px 0 16px' }}>اختار وين ترجع. الرصيد توصله توّا، والرجوع لبطاقتك المصرفية ولا محفظتك يندار باليد وياخذ وقت أطول.</p>
              {login ? <Login note="ادخل برقمك باش ينضاف المبلغ لرصيدك." done={() => { void refund('BALANCE'); }} /> : (
                <div className="row" style={{ flexWrap: 'wrap' }}><button type="button" className="btn" disabled={busy} onClick={() => (verified ? refund('BALANCE') : setLogin(true))}>لرصيدي توّا</button><button type="button" className="btn line" disabled={busy} onClick={() => refund('GATEWAY')}>لنفس طريقة الدفع</button></div>
              )}
            </section>
          )}
          {o.refund.sendingMinor > 0 && <div className="note"><Undo2 size={21} /><span>{lyd(o.refund.sendingMinor)} د.ل راجعة لطريقة الدفع اللي دفعت بيها.</span></div>}
          {!unpaid && o.status !== 'NEEDS_REVIEW' ? o.items.map(i => <Code key={i.id} orderId={o.id} item={i} />) : o.items.map(i => (
            <div key={i.id} className="line-item"><CardImg k={i.imageKey} name={i.name} /><div className="grow"><b>بطاقة {i.name}</b><div className="where muted"><bdi>{face(i.faceMinor, i.currency)}</bdi><Where code={i.region} /></div></div><b className="nw">{lyd(i.priceMinor)} د.ل</b></div>
          ))}
        </div>
        <aside className="panel">
          {unpaid ? (
            <><div className="between sum" style={{ marginBottom: 16 }}><span>الإجمالي</span><span>{lyd(o.totalMinor)} د.ل</span></div><button type="button" className="btn big" onClick={pay}>كمّل الدفع</button></>
          ) : (
            <>
              {brands.length === 1 ? <><h2 style={{ fontSize: 20, marginBottom: 10 }}>كيف تستعمله</h2><Steps text={brands[0]!.redeemAr} /></> : brands.map(b => <details key={b.id}><summary>كيف تستعمل {b.name}<ChevronDown size={20} /></summary><Steps text={b.redeemAr} /></details>)}
              <div className="rows" style={brands.length ? { marginTop: 22 } : { margin: 0, padding: 0, border: 0 }}>
                <div className="between"><span>دفعت</span><b>{lyd(o.totalMinor)} د.ل</b></div>
                {o.paidMethod && <div className="between"><span>الطريقة</span><b>{o.paidMethod}</b></div>}
                {o.giftTo && <div className="between"><span>هدية لرقم</span><b dir="ltr">{o.giftTo.replace('+218', '0')}</b></div>}
              </div>
              {delivered > 0 && <SupportLink className="accent">الكود ما خدمش؟</SupportLink>}
            </>
          )}
        </aside>
      </div>
      {going && <Opening url={going.url} />}
    </>
  );
}
