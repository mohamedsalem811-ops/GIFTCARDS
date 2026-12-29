'use client';
import type { OrderView, PaymentView } from '@leptis/contracts';
import { CircleAlert, CircleX, Clock, CreditCard } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiFail, message } from '@/lib/api';
import { face, lyd } from '@/lib/format';
import { SupportLink } from './bits';
import { Opening } from './checkout';
import { useShop } from './shop';
import { CardImg, Mark, Tick, Where } from './ui';

type State = 'wait' | 'late' | 'fail' | 'review' | 'done' | 'lost';
const LATE_AFTER = 30_000;

export function Receipt({ order }: { order: OrderView }) {
  return (
    <section className="receipt" aria-label="الطلب">
      <div className="minis">{order.items.map(i => (
        <div key={i.id} className="mini"><CardImg k={i.imageKey} name={i.name} eager /><div className="grow"><b>بطاقة {i.name}</b><div className="where muted" style={{ fontSize: 15 }}><bdi>{face(i.faceMinor, i.currency)}</bdi><Where code={i.region} /></div></div><b className="nw">{lyd(i.priceMinor)} د.ل</b></div>
      ))}</div>
      <div className="rows" style={{ paddingTop: 14, fontSize: 15 }}>
        <div className="between"><span>رقم الطلب</span><bdi>{order.number}</bdi></div>
        {order.items.length > 1 && <div className="between"><span>الإجمالي</span><b>{lyd(order.totalMinor)} د.ل</b></div>}
      </div>
    </section>
  );
}

function Ends({ children }: { children: ReactNode }) {
  return <div className="ends" aria-hidden="true"><span><CreditCard size={32} /></span><span className="way-line">{children}</span><span><Mark size={38} /></span></div>;
}

export function Verify({ id }: { id: string }) {
  const { reload } = useShop();
  const [state, setState] = useState<State>('wait');
  const [order, setOrder] = useState<OrderView | null>(null);
  const [busy, setBusy] = useState(false);
  const [going, setGoing] = useState<{ url: string | null } | null>(null);
  const [error, setError] = useState('');
  const started = useRef(0);
  const orderId = useRef('');

  const check = useCallback(async (): Promise<State> => {
    let next: State;
    try {
      const p = await api<PaymentView>('GET', `/payments/${id}`);
      if (!orderId.current) {
        orderId.current = p.orderId;
        api<OrderView>('GET', `/orders/${p.orderId}`).then(setOrder, () => { orderId.current = ''; });
      }
      next = p.state === 'PAID' ? 'done' : p.state === 'NOT_PAID' ? 'fail' : p.state === 'REVIEW' ? 'review' : Date.now() - started.current > LATE_AFTER ? 'late' : 'wait';
    } catch (e) {
      // This browser does not own the payment. Anything else is a connection problem, so keep waiting.
      if (e instanceof ApiFail && [400, 401, 404].includes(e.status)) next = 'lost';
      else next = Date.now() - started.current > LATE_AFTER ? 'late' : 'wait';
    }
    setState(next);
    return next;
  }, [id]);

  useEffect(() => {
    started.current ||= Date.now();
    let timer: ReturnType<typeof setTimeout>, stop = false;
    const loop = async () => {
      const s = document.hidden ? 'wait' : await check();
      if (!stop && (s === 'wait' || s === 'late')) timer = setTimeout(loop, s === 'wait' ? 2000 : 6000);
    };
    void loop();
    return () => { stop = true; clearTimeout(timer); };
  }, [check]);
  useEffect(() => { if (state === 'done') void reload().catch(() => {}); }, [state, reload]);

  const ask = async () => { setBusy(true); await check(); setBusy(false); };
  const retry = async () => {
    setError(''); setGoing({ url: null });
    try {
      const r = await api<{ url: string }>('POST', `/orders/${orderId.current}/payments`, { method: 'EZONE' });
      setGoing({ url: r.url });
      location.assign(r.url);
    } catch (e) {
      setGoing(null);
      setError(e instanceof ApiFail && e.code === 'PRICE_CHANGED' ? 'السعر تبدّل من وقت طلبت. اطلب البطاقة من جديد بالسعر الجديد.' : message(e));
    }
  };

  const text: Record<State, [art: ReactNode, title: string, body: string]> = {
    wait: [<Ends key="w"><i /></Ends>, 'نتأكدو من دفعتك', 'عادة تاخذ ثواني. خليك في الصفحة، وما تدفعش مرة ثانية.'],
    late: [<Ends key="l"><Clock size={30} /></Ends>, 'دفعتك مازالت تتأكد', 'التأكيد تأخر شوية. تقدر تسكّر الصفحة، ونبعثولك رسالة أول ما البطاقة تجهز.'],
    review: [<Ends key="r"><Clock size={30} /></Ends>, 'نراجعو في دفعتك', 'المبلغ اللي وصلنا مش نفس مبلغ الطلب. نراجعوه ونتواصلو معاك، وما تدفعش مرة ثانية.'],
    fail: [<Ends key="f"><CircleX size={30} /></Ends>, 'ما وصلتناش الدفعة', 'طلبك مازال محفوظ. جرّب مرة ثانية، ولا اختار طريقة دفع غيرها.'],
    done: [<div key="d" className="ends"><Tick size={62} /></div>, 'تم الدفع', 'الكود وطريقة الاستعمال في صفحة الطلب.'],
    lost: [<Ends key="x"><CircleX size={30} /></Ends>, 'ما لقيناش الدفعة هذي هنا', 'افتح الرابط من نفس المتصفح اللي دفعت منه، ولا ادخل لحسابك.'],
  };
  const [art, title, body] = text[state];
  return (
    <div className="verify">
      <div aria-live="polite">{art}<h1>{title}</h1><p>{body}</p></div>
      {order && <Receipt order={order} />}
      {state === 'fail' && <div className="note" style={{ marginTop: 14, textAlign: 'start' }}><CircleAlert size={21} /><span>لو انخصم منك المبلغ، ما تدفعش مرة ثانية. نقعدو نتأكدو من الدفعة يوم كامل، وتلقاها في «طلباتي».</span></div>}
      {error && <div className="note alert" role="alert" style={{ marginTop: 14, textAlign: 'start' }}><CircleAlert size={21} /><span>{error}</span></div>}
      <div className="acts">
        {state === 'fail' && order && (error ? <Link href={`/cards/${order.items[0]!.productSlug}`} className="btn big">افتح البطاقة</Link> : <button type="button" className="btn big" onClick={retry}>جرّب مرة ثانية</button>)}
        {(state === 'fail' || state === 'review') && <SupportLink className="btn big line">تواصل معانا</SupportLink>}
        {(state === 'wait' || state === 'late') && <button type="button" className={`btn big ${state === 'wait' ? 'line' : ''}`} disabled={busy} onClick={ask}>تأكد توّا</button>}
        {(state === 'late' || state === 'lost') && <Link href="/account" className="btn big line">طلباتي</Link>}
        {state === 'done' && <Link href={`/orders/${orderId.current}`} className="btn big">شوف بطاقتك</Link>}
      </div>
      {going && <Opening url={going.url} />}
    </div>
  );
}
