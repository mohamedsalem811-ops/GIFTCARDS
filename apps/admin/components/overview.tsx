'use client';
import type { OverviewView, PriceRow } from '@leptis/contracts';
import { type CSSProperties, useEffect, useState } from 'react';
import { pct } from '@/lib/format';
import { Err, Propose, useAct } from './act';
import { Prices } from './ui';

export function Margin({ now, prices }: { now: number | null; prices: PriceRow[] }) {
  const [bps, set] = useState(now ?? 400);
  useEffect(() => set(now ?? 400), [now]);
  const changed = bps !== now;
  return (
    <>
      <label htmlFor="mg" className="between" style={{ alignItems: 'baseline' }}><span className="muted">يطبّق على كل المنتجات اللي ما عندهاش هامش خاص</span><b style={{ fontSize: 26, fontWeight: 700 }} className="num">{now === null && !changed ? 'مش محدّد' : pct(bps)}</b></label>
      <input id="mg" type="range" min={100} max={2000} step={50} value={bps} style={{ '--at': `${(bps - 100) / 19}%` } as CSSProperties} onChange={e => set(Number(e.target.value))} aria-valuetext={pct(bps)} />
      <Propose kind="PRICING" payload={changed ? { marginBps: bps } : null}><Prices rows={prices} /></Propose>
    </>
  );
}

const seasons: [code: OverviewView['look']['season'] | null, name: string][] = [['AUTO', 'حسب التاريخ'], ['NONE', 'بدون'], ['SNOW', 'ثلج'], ['SEA', 'صيف'], [null, 'رمضان'], [null, 'العيد']];
const says = { AUTO: 'ثلج من 15 ديسمبر لـ 5 يناير، وبحر من يونيو لـ أغسطس.', NONE: 'الرئيسية بلا أي مظهر موسمي.', SNOW: 'الثلج ظاهر في الرئيسية.', SEA: 'البحر ظاهر في الرئيسية.' };
export function Look({ look }: { look: OverviewView['look'] }) {
  const { run, busy, error } = useAct();
  const dated = look.season === 'SNOW' || look.season === 'SEA';
  return (
    <>
      <div className="seasons" role="radiogroup" aria-label="المظهر الموسمي">
        {seasons.map(([code, name]) => (
          <button key={name} type="button" role="radio" className="pick" aria-checked={look.season === code} disabled={busy || code === null} title={code === null ? 'الرسم مازال ما تصمّمش' : undefined} onClick={() => run('look', { season: code, until: null })}>{name}</button>
        ))}
      </div>
      <p className="muted small" style={{ marginTop: 12 }}>{says[look.season]} رمضان والعيد مازال ما تصمّموش.</p>
      {dated && <label className="field" style={{ marginTop: 12 }}><span>آخر يوم (اختياري)</span><input type="date" value={look.until ?? ''} disabled={busy} onChange={e => run('look', { season: look.season, until: e.target.value || null })} /><small>بعده يرجع المظهر حسب التاريخ.</small></label>}
      <Err>{error}</Err>
    </>
  );
}
