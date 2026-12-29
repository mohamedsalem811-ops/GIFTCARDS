'use client';
import type { CategoryView, MethodView, PricingView } from '@leptis/contracts';
import { useEffect, useState } from 'react';
import { pct, typed } from '@/lib/format';
import { Err, Propose, useAct } from './act';

type Unit = 'pct' | 'lyd' | 'hour' | 'min';
const units: Record<Unit, { sign: string; k: number }> = { pct: { sign: '%', k: 100 }, lyd: { sign: 'د.ل', k: 1000 }, hour: { sign: 'ساعة', k: 1 }, min: { sign: 'دقيقة', k: 1 } };
const show = (v: number | null, u: Unit) => (v === null ? '' : String(v / units[u].k));

/** One number. Gives back null for empty, and undefined while what is typed is not a number. */
function Num({ label, hint, unit, text, set, bad, empty }: { label: string; hint?: string; unit: Unit; text: string; set: (s: string) => void; bad?: boolean; empty?: string }) {
  return <label className="field"><span>{label}</span><span className="with"><input inputMode="decimal" value={text} placeholder={empty} aria-invalid={bad} onChange={e => set(e.target.value)} /><i>{units[unit].sign}</i></span>{(bad || hint) && <small className={bad ? 'bad' : ''}>{bad ? 'اكتب رقم' : hint}</small>}</label>;
}
const read = (text: string, u: Unit): number | null | undefined => {
  if (!text.trim()) return null;
  const n = typed(text);
  return n === null ? undefined : Math.round(n * units[u].k);
};

interface Field { key: string; label: string; hint?: string; unit: Unit; now: number | null; canBeEmpty?: boolean }
/** A few numbers that go to approval together. Only the ones that changed are sent. */
export function Numbers({ kind, fields }: { kind: 'PRICING' | 'LIMITS'; fields: Field[] }) {
  const start = () => Object.fromEntries(fields.map(f => [f.key, show(f.now, f.unit)]));
  const [text, set] = useState<Record<string, string>>(start);
  const values = fields.map(f => ({ f, v: read(text[f.key] ?? '', f.unit) }));
  const bad = (v: number | null | undefined, f: Field) => v === undefined || (v === null && !f.canBeEmpty);
  const changed = values.filter(({ f, v }) => !bad(v, f) && v !== f.now);
  const payload = changed.length && !values.some(({ f, v }) => bad(v, f)) ? Object.fromEntries(changed.map(({ f, v }) => [f.key, v])) : null;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="grid2">{values.map(({ f, v }) => <Num key={f.key} label={f.label} hint={f.hint} unit={f.unit} text={text[f.key] ?? ''} bad={bad(v, f)} empty={f.canBeEmpty ? 'بلا حد' : ''} set={s => set(t => ({ ...t, [f.key]: s }))} />)}</div>
      <Propose kind={kind} payload={payload} onSent={() => set(start())} />
    </div>
  );
}

function One({ kind, target, now, name, logo, general }: { kind: 'CATEGORY_MARGIN' | 'PRODUCT_MARGIN' | 'FEE'; target: object; now: number | null; name: React.ReactNode; logo?: string; general?: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, set] = useState(show(now, 'pct'));
  useEffect(() => set(show(now, 'pct')), [now]);
  const v = read(text, 'pct');
  const bad = v === undefined || (v === null && !general);
  const field = kind === 'FEE' ? 'feeBps' : 'marginBps';
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="line">{logo && <span className="pay"><img src={`/pay/${logo}.webp`} alt="" /></span>}<span className="grow"><b>{name}</b></span><span className={now === null ? 'muted' : 'num'}>{now === null ? (kind === 'FEE' ? 'مش محدّدة' : 'الهامش العام') : <b>{pct(now)}</b>}</span><button type="button" className="btn line2 sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'سكّر' : 'غيّر'}</button></div>
      {open && <><Num label={kind === 'FEE' ? 'العمولة' : 'الهامش'} hint={general ? 'خليها فاضية باش يستعمل الهامش العام' : 'نفس الرقم اللي في عقد Ezone'} unit="pct" text={text} set={set} bad={bad} /><Propose kind={kind} payload={bad || v === now ? null : { ...target, [field]: v }} /></>}
    </div>
  );
}
export const Categories = ({ list }: { list: CategoryView[] }) => <div className="lines">{list.map(c => <One key={c.code} kind="CATEGORY_MARGIN" target={{ code: c.code }} now={c.marginBps} name={c.name} general />)}</div>;
export const Fees = ({ list }: { list: MethodView[] }) => <div className="lines">{list.map(m => <One key={m.code} kind="FEE" target={{ code: m.code }} now={m.feeBps} name={m.name} logo={m.logo} />)}</div>;
export const ProductMargin = ({ id, now, name }: { id: string; now: number | null; name: string }) => <One kind="PRODUCT_MARGIN" target={{ productId: id }} now={now} name={name} general />;

export function Rate({ now }: { now: PricingView['rate'] }) {
  const { run, busy, error } = useAct();
  const [text, set] = useState('');
  const [said, say] = useState<string | null>(null);
  const n = typed(text);
  return (
    <form className="stack" style={{ gap: 12 }} onSubmit={e => {
      e.preventDefault();
      say(null);
      if (n) run<{ applied: boolean }>('rate', { rateMicro: Math.round(n * 1_000_000) }, r => { say(r.applied ? 'تطبّق السعر الجديد.' : 'الفرق كبير، فانبعث للموافقة.'); set(''); });
    }}>
      <label className="field"><span>اكتب سعر جديد باليد</span><span className="with"><input inputMode="decimal" value={text} onChange={e => set(e.target.value)} placeholder={now.lastMicro ? String(now.lastMicro / 1_000_000) : '11.50'} /><i>د.ل</i></span><small>التغيير العادي يتطبّق طول. الكبير يستنى شخص ثاني.</small></label>
      <div className="wrapline"><button className="btn" disabled={busy || !n || n < 1 || n > 100}>طبّق السعر</button>{said && <span className="good" role="status">{said}</span>}</div>
      <Err>{error}</Err>
    </form>
  );
}
