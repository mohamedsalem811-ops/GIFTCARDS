'use client';
import type { BalanceView, GiftView, OrderView } from '@leptis/contracts';
import { ChevronLeft, CircleAlert, CircleCheck, Clock, CreditCard, Gift, LogOut, ReceiptText, Ticket, Undo2, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, message } from '@/lib/api';
import { day, face, lyd } from '@/lib/format';
import { Login } from './login';
import { Code } from './order';
import { useShop } from './shop';
import { CardImg } from './ui';

const tabs = [['orders', ReceiptText, 'طلباتي'], ['cards', Ticket, 'بطاقاتي'], ['balance', Wallet, 'رصيدي']] as const;
type Tab = (typeof tabs)[number][0];

function Status({ o }: { o: OrderView }) {
  const back = o.items.every(i => i.status === 'REFUNDED' || i.status === 'REFUND_PENDING');
  const [Icon, text, tone] = o.status === 'AWAITING_PAYMENT' || o.status === 'EXPIRED' ? [CreditCard, 'ما اندفعتش', 'muted'] as const
    : o.status === 'NEEDS_REVIEW' ? [CircleAlert, 'نراجعو فيها', 'accent'] as const : o.status === 'PROCESSING' ? [Clock, 'قيد التنفيذ', 'accent'] as const
    : o.refund.chooseMinor > 0 ? [CircleAlert, 'اختار فلوسك', 'accent'] as const : back ? [Undo2, 'رجعت فلوسها', 'muted'] as const : [CircleCheck, 'وصلت', 'good'] as const;
  return <span className={`st ${tone}`}><Icon size={17} />{text}</span>;
}

export function Account() {
  const { open, verified, signedIn } = useShop();
  const [tab, setTab] = useState<Tab>('orders');
  const [orders, setOrders] = useState<OrderView[] | null>(null);
  const [gifts, setGifts] = useState<GiftView[]>([]);
  const [balance, setBalance] = useState<BalanceView | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      await open();
      const [o, g, b] = await Promise.all([api<OrderView[]>('GET', '/orders'), api<GiftView[]>('GET', '/gifts'), api<BalanceView>('GET', '/balance')]);
      setOrders(o); setGifts(g); setBalance(b); setError('');
    } catch (e) { setError(message(e)); }
  }, [open]);
  useEffect(() => { void load(); }, [load, verified]);
  useEffect(() => {
    const read = () => { const t = tabs.find(x => x[0] === location.hash.slice(1)); if (t) setTab(t[0]); };
    read();
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);
  const choose = (t: Tab) => { setTab(t); history.replaceState(null, '', `#${t}`); };
  const leave = async () => { await api('POST', '/session/end').catch(() => {}); setOrders(null); signedIn(false); };

  const cards = (orders ?? []).flatMap(o => o.items.filter(i => i.status === 'DELIVERED').map(i => ({ o, i })));
  return (
    <div className="acc">
      <div>
        <div role="tablist" aria-label="حسابي" className="tabs">
          {tabs.map(([k, Icon, text]) => <button key={k} type="button" role="tab" id={`tab-${k}`} aria-controls="panel" aria-selected={tab === k} className="pick" onClick={() => choose(k)}><Icon size={20} />{text}</button>)}
        </div>
        {verified && <button type="button" className="pick desk muted" style={{ border: 0, background: 'none', marginTop: 6 }} onClick={leave}><LogOut size={20} />خروج</button>}
      </div>
      <div className="panel" role="tabpanel" id="panel" aria-labelledby={`tab-${tab}`}>
        {error && <div className="note alert" role="alert" style={{ marginBottom: 16 }}><CircleAlert size={21} /><span>{error} <button type="button" className="accent" onClick={load}>جرّب</button></span></div>}
        {verified === false && tab !== 'balance' && <div className="note" style={{ marginBottom: 16 }}><CircleAlert size={21} /><span>تشوف في طلبات المتصفح هذا بس. <button type="button" className="accent" onClick={() => choose('balance')}>ادخل برقمك</button> باش تلقاها من أي جهاز.</span></div>}

        {tab === 'orders' && (
          <>
            <h2 style={{ fontSize: 22, marginBottom: 14 }}>طلباتي</h2>
            {orders?.length === 0 && <div className="none"><ReceiptText size={38} /><b style={{ marginBottom: 18 }}>ما عندكش طلبات</b><Link href="/cards" className="btn">تسوّق البطاقات</Link></div>}
            <ul className="orders">
              {orders?.map(o => {
                const i = o.items[0]!;
                return (
                  <li key={o.id}><Link href={`/orders/${o.id}`}>
                    <CardImg k={i.imageKey} name={i.name} />
                    <span className="grow"><b dir="ltr" style={{ display: 'block', textAlign: 'right' }}>{i.name} {face(i.faceMinor, i.currency)}</b><span className="small muted">{o.items.length > 1 && `ومعاها ${o.items.length - 1}، `}<bdi>{o.number}</bdi>، {day(o.createdAt)}</span><span className="phone"><Status o={o} /></span></span>
                    <span className="desk"><Status o={o} /></span><b className="nw">{lyd(o.totalMinor)} د.ل</b><ChevronLeft size={18} className="muted desk" />
                  </Link></li>
                );
              })}
            </ul>
          </>
        )}

        {tab === 'cards' && (
          <>
            <h2 style={{ fontSize: 22, marginBottom: 18 }}>بطاقاتي</h2>
            {gifts.map(g => (
              <section key={g.orderId} style={{ marginBottom: 24 }}>
                <p className="row" style={{ marginBottom: 10 }}><Gift size={20} className="accent" /><b>هدية من {g.from}</b></p>
                {g.message && <p className="muted" style={{ marginBottom: 12 }}>«{g.message}»</p>}
                <div className="codes">{g.items.map(i => <Code key={i.id} orderId={g.orderId} item={i} />)}</div>
              </section>
            ))}
            {orders && cards.length === 0 && gifts.length === 0 && <div className="none"><Ticket size={38} /><b>ما عندكش بطاقات</b><p>أي بطاقة تشريها تلقاها هنا مع كودها.</p></div>}
            <div className="mycards">
              {cards.map(({ o, i }) => <Link key={i.id} href={`/orders/${o.id}`} className="tile"><CardImg k={i.imageKey} name={i.name} /><b dir="ltr" style={{ display: 'block', textAlign: 'right', marginTop: 9, fontSize: 15 }}>{i.name} {face(i.faceMinor, i.currency)}</b><span className="small muted">{i.opened ? 'انكشف الكود' : 'الكود ما انكشفش'}</span></Link>)}
            </div>
          </>
        )}

        {tab === 'balance' && (verified === false ? (
          <div style={{ padding: '12px 0' }}><Login note="ادخل برقمك. طلباتك من المتصفح هذا تنتقل لحسابك، وتلقاها من أي جهاز." done={load} /></div>
        ) : balance && (
          <>
            <div className="balance"><span>رصيدك</span><strong>{lyd(balance.minor)} <small style={{ fontSize: 20 }}>د.ل</small></strong><span className="small">تقدر تدفع بيه أي بطاقة.</span></div>
            <ul className="moves" style={{ marginTop: 18 }}>
              {balance.moves.map(m => <li key={m.at + m.minor}><span><span style={{ fontWeight: 500 }}>{m.kind === 'REFUND' ? 'رجوع فلوس' : 'شراء'}، طلب <bdi>{m.order}</bdi></span><br /><span className="small muted">{day(m.at)}</span></span><b dir="ltr">{m.minor > 0 ? '+' : '−'}{lyd(Math.abs(m.minor))}</b></li>)}
            </ul>
          </>
        ))}
        {verified && <button type="button" className="btn line phone" style={{ marginTop: 24 }} onClick={leave}><LogOut size={18} />خروج</button>}
        {verified && <p style={{ marginTop: 18, textAlign: 'center' }}><Link href="/account/delete" className="small muted" style={{ textDecoration: 'underline' }}>احذف حسابي</Link></p>}
      </div>
    </div>
  );
}
