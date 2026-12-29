'use client';
import { useState } from 'react';
import { Err, useAct } from './act';

export function Sent({ id }: { id: string }) {
  const { run, busy, error } = useAct();
  const [ref, set] = useState('');
  return (
    <form className="wrapline" onSubmit={e => { e.preventDefault(); run(`refunds/${id}/sent`, { gatewayRef: ref }); }}>
      <label className="field grow"><span>رقم العملية في لوحة Ezone</span><input dir="ltr" required minLength={3} maxLength={100} value={ref} onChange={e => set(e.target.value)} /></label>
      <button className="btn" style={{ alignSelf: 'end' }} disabled={busy}>بعثتها</button>
      <Err>{error}</Err>
    </form>
  );
}
