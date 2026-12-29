'use client';
import { useState } from 'react';
import { typed } from '@/lib/format';
import { Propose } from './act';

export function WrongAmount({ attemptId }: { attemptId: string }) {
  const [text, set] = useState('');
  const n = typed(text);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <label className="field"><span>شن المبلغ اللي وصل فعلاً في لوحة Ezone؟</span><span className="with"><input inputMode="decimal" value={text} onChange={e => set(e.target.value)} placeholder="0.00" /><i>د.ل</i></span><small>المبلغ هذا يرجع للزبون. لو ما وصل شي اكتب 0.</small></label>
      <Propose kind="WRONG_AMOUNT" payload={n === null ? null : { attemptId, receivedMinor: Math.round(n * 1000) }} />
    </div>
  );
}

export function SupplierRefused({ itemId }: { itemId: string }) {
  const [on, set] = useState(false);
  if (!on) return <button type="button" className="btn line2 sm" onClick={() => set(true)}>المورّد أكّد إنه ما بعثهاش</button>;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <p className="small">استعمل هذي بس لو المورّد كتبلك بصريح العبارة إن رقم الشراء هذا ما طلعتش بيه بطاقة. بعد الموافقة نجربو مورّد ثاني، ولا ترجع الفلوس للزبون.</p>
      <Propose kind="SUPPLIER_REFUSED" payload={{ itemId }} />
    </div>
  );
}
