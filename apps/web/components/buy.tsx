'use client';
import type { ProductDetail, ProductView } from '@leptis/contracts';
import { CircleCheck, CreditCard, Lock, Minus, Plus, ShoppingCart, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { message } from '@/lib/api';
import { face, lyd } from '@/lib/format';
import { BodyClass } from './bits';
import { useShop } from './shop';
import { Where } from './ui';

export function Qty({ value, set, min = 1 }: { value: number; set: (n: number) => void; min?: number }) {
  return (
    <div className="qty">
      <button type="button" aria-label="زيد وحدة" disabled={value >= 10} onClick={() => set(value + 1)}><Plus size={20} /></button>
      <span aria-live="polite">{value}</span>
      <button type="button" aria-label="نقّص وحدة" disabled={value <= min} onClick={() => set(value - 1)}><Minus size={20} /></button>
    </div>
  );
}

/** Sends a copy of the card flying to the cart icon that is on screen. */
function fly(): Promise<unknown> {
  const card = document.querySelector<HTMLElement>('[data-fly]');
  const cart = [...document.querySelectorAll<HTMLElement>('[data-cart]')].find(e => e.offsetParent);
  if (!card || !cart || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
  const a = card.getBoundingClientRect(), b = cart.getBoundingClientRect();
  const ghost = card.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('data-fly');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.className = 'pd-hero';
  Object.assign(ghost.style, { position: 'fixed', left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, minHeight: '0', padding: '0', overflow: 'visible', zIndex: '50', pointerEvents: 'none' });
  document.body.append(ghost);
  const x = b.left + b.width / 2 - a.left - a.width / 2, y = b.top + b.height / 2 - a.top - a.height / 2;
  return ghost.animate([
    { transform: 'none', opacity: 1 },
    { transform: `translate(${x * 0.45}px,${y * 0.45 - 60}px) rotate(8deg) scale(.6)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${x}px,${y}px) rotate(5deg) scale(.1)`, opacity: 0.5 },
  ], { duration: 480, easing: 'cubic-bezier(.77,0,.175,1)' }).finished.catch(() => {}).finally(() => ghost.remove());
}

export function Buy({ p, same }: { p: ProductDetail; same: ProductView[] }) {
  const { cart, count, setItem } = useShop();
  const router = useRouter();
  const values = p.variants.filter(v => v.minFaceMinor === v.maxFaceMinor);
  const [id, setId] = useState(() => (values.find((v, i) => i > 0 && v.priceMinor !== null) ?? values.find(v => v.priceMinor !== null) ?? values[0])?.id);
  const [q, setQ] = useState(1);
  const [state, setState] = useState<{ added?: boolean; busy?: boolean; error?: string }>({});
  const v = values.find(x => x.id === id);
  const price = v?.priceMinor ?? null;

  const add = async () => {
    if (!v) return;
    setState({ busy: true });
    try {
      const has = cart?.items.find(i => i.variantId === v.id && i.faceMinor === v.minFaceMinor)?.quantity ?? 0;
      await Promise.all([setItem(v.id, v.minFaceMinor, Math.min(10, has + q)), fly()]);
      setState({ added: true });
    } catch (e) {
      setState({ error: message(e) });
    }
  };
  return (
    <>
      <BodyClass name="barred" />
      {same.length > 1 && (
        <div>
          <h2 className="sub">من أي منطقة حسابك؟</h2>
          <div className="choices">{same.map(x => <Link key={x.id} href={`/cards/${x.slug}`} replace scroll={false} className="pick" aria-current={x.id === p.id ? 'true' : undefined}><Where code={x.region} size={20} /></Link>)}</div>
        </div>
      )}
      <aside className="buy panel" aria-label="الشراء">
        <h2 className="sub">اختار القيمة</h2>
        <div className="values">
          {values.map(x => (
            <button key={x.id} type="button" className="value" aria-pressed={x.id === id} disabled={x.priceMinor === null} onClick={() => { setId(x.id); setState({}); }}>
              <b dir="ltr">{face(x.minFaceMinor, x.currency)}</b><span>{x.priceMinor === null ? 'كمّلت' : `${lyd(x.priceMinor)} د.ل`}</span>
            </button>
          ))}
        </div>
        <div className="paybar">
          <div className="buy-qty between"><span>الكمية</span><Qty value={q} set={n => { setQ(n); setState({}); }} /></div>
          <div className="buy-total between">
            <span><span className="muted">تدفع</span><br /><span className="total" aria-live="polite">{price === null ? '—' : <><span className="roll" key={`${id}${q}`}>{lyd(price * q)}</span> <small>د.ل</small></>}</span></span>
            {price !== null && <span className="stock row good" style={{ gap: 7 }}><CircleCheck size={18} />متوفرة</span>}
          </div>
          <div className="buy-go">
            <button type="button" className="btn big" disabled={price === null} onClick={() => router.push(`/checkout?card=${p.slug}&v=${v!.minFaceMinor}&q=${q}`)}>{price === null ? 'مش متوفرة توّا' : 'اشري الآن'}</button>
            <button type="button" className="btn big line" disabled={price === null || state.busy} onClick={add} aria-label="زيدها للسلة" data-cart><ShoppingCart size={21} /><span className="desk">زيدها للسلة</span></button>
          </div>
          {state.added && <div className="added" role="status"><CircleCheck size={22} className="good" /><span className="grow">زدناها. في السلة {count}</span><Link href="/cart" className="accent">شوف السلة</Link></div>}
          {state.error && <div className="added" role="alert">{state.error}</div>}
        </div>
        <ul className="facts"><li><CreditCard size={19} />بطاقة مصرفية ولا محفظة إلكترونية</li><li><Wallet size={19} />ولا من رصيدك في ليبتس كارد</li><li><Lock size={19} />السعر ثابت 10 دقائق لما تبدا الدفع</li></ul>
      </aside>
    </>
  );
}
