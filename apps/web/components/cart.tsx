'use client';
import { ShoppingCart, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { message } from '@/lib/api';
import { face, lyd } from '@/lib/format';
import { Qty } from './buy';
import { useShop } from './shop';
import { CardImg, Where } from './ui';

export function Cart() {
  const { cart, setItem, count } = useShop();
  const [error, setError] = useState('');
  if (!cart) return <p className="muted" style={{ padding: '40px 0' }}>لحظة…</p>;
  if (cart.items.length === 0) return <div className="none"><ShoppingCart size={40} /><b style={{ marginBottom: 18 }}>سلتك فاضية</b><Link href="/cards" className="btn">تسوّق البطاقات</Link></div>;
  const set = (variantId: string, faceMinor: number, n: number) => { setError(''); setItem(variantId, faceMinor, n).catch(e => setError(message(e))); };
  const gone = cart.items.some(i => i.unitMinor === null);
  return (
    <div className="split">
      <ul style={{ paddingBottom: 90 }}>
        {cart.items.map(i => (
          <li key={i.variantId + i.faceMinor} className="line-item">
            <CardImg k={i.imageKey} name={i.name} />
            <div className="grow">
              <Link href={`/cards/${i.slug}`} className="name"><b dir="ltr">{i.name}</b></Link>
              <span className="where muted" style={{ fontSize: 15 }}><bdi>{face(i.faceMinor, i.currency)}</bdi><Where code={i.region} /></span>
              <span className="price phone">{i.unitMinor === null ? <span className="accent small">كمّلت، احذفها باش تكمّل</span> : `${lyd(i.unitMinor * i.quantity)} د.ل`}</span>
            </div>
            <Qty value={i.quantity} set={n => set(i.variantId, i.faceMinor, n)} />
            <span className="price desk">{i.unitMinor === null ? <span className="accent small">كمّلت</span> : `${lyd(i.unitMinor * i.quantity)} د.ل`}</span>
            <button type="button" className="icon muted" aria-label={`احذف ${i.name}`} onClick={() => set(i.variantId, i.faceMinor, 0)}><Trash2 size={20} /></button>
          </li>
        ))}
      </ul>
      <aside className="panel" aria-label="المجموع">
        {error && <p role="alert" className="accent" style={{ marginBottom: 10 }}>{error}</p>}
        <div className="rows" style={{ margin: '0 0 20px', padding: 0, border: 0 }}>
          <div className="between desk"><span>عدد البطاقات</span><span>{count}</span></div>
          <div className="between sum"><span>الإجمالي</span><span aria-live="polite">{cart.totalMinor === null ? '—' : <><span className="roll" key={cart.totalMinor}>{lyd(cart.totalMinor)}</span> د.ل</>}</span></div>
        </div>
        {gone ? <button type="button" className="btn big" disabled>احذف البطاقة اللي كمّلت</button> : <Link href="/checkout" className="btn big">كمّل الدفع</Link>}
        <p className="muted small desk" style={{ marginTop: 14 }}>يتثبّت السعر 10 دقائق لما تبدا الدفع.</p>
      </aside>
    </div>
  );
}
