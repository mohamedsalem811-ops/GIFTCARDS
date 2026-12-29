'use client';
import type { ChangeKind, ChangeView } from '@leptis/contracts';
import { Moon, Sun } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState, useTransition } from 'react';
import { message, send } from '@/lib/send';
import { Prices } from './ui';

/** Sends one request, then reloads what the page shows from the server. */
export function useAct() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = <T,>(path: string, body?: unknown, after?: (r: T) => void) => start(async () => {
    setError(null);
    try {
      const r = await send<T>(path, body);
      after?.(r);
      router.refresh();
    } catch (e) {
      setError(message(e));
      router.refresh();
    }
  });
  return { run, busy, error, setError };
}
export const Err = ({ children }: { children: ReactNode }) => (children ? <p className="err" role="alert">{children}</p> : null);

/** `sure` asks once more before doing something that is hard to take back. */
export function Act({ path, body, children, sure, className = 'btn line2', disabled }: { path: string; body?: unknown; children: ReactNode; sure?: string; className?: string; disabled?: boolean }) {
  const { run, busy, error } = useAct();
  const [asking, setAsking] = useState(false);
  const go = () => { setAsking(false); run(path, body); };
  return (
    <span style={{ display: 'inline-grid', gap: 6 }}>
      {asking ? (
        <span className="box" style={{ padding: 12 }}>
          <span className="small">{sure}</span>
          <span className="row"><button type="button" className="btn sm" onClick={go} autoFocus>أكّد</button><button type="button" className="btn line2 sm" onClick={() => setAsking(false)}>لا</button></span>
        </span>
      ) : <button type="button" className={className} disabled={busy || disabled} onClick={() => (sure ? setAsking(true) : go())}>{children}</button>}
      <Err>{error}</Err>
    </span>
  );
}

export function Switch({ on, path, field = 'isEnabled', extra, label, sure, disabled }: { on: boolean; path: string; field?: string; extra?: object; label: string; sure?: string; disabled?: boolean }) {
  const { run, busy, error } = useAct();
  const [asking, setAsking] = useState(false);
  const flip = () => { setAsking(false); run(path, { ...extra, [field]: !on }); };
  if (asking) {
    return <span className="row"><button type="button" className="btn sm" onClick={flip} autoFocus>{sure}</button><button type="button" className="btn line2 sm" onClick={() => setAsking(false)}>لا</button></span>;
  }
  return (
    <span style={{ display: 'inline-grid', justifyItems: 'end' }}>
      <button type="button" role="switch" className="sw" aria-checked={on} aria-label={label} disabled={busy || disabled} onClick={() => (sure && on ? setAsking(true) : flip())} />
      <Err>{error}</Err>
    </span>
  );
}

type Pair = NonNullable<ChangeView['prices']>;
/**
 * A change that a second person must approve. Shows its effect on real prices before it can be sent.
 * `payload` is null while there is nothing to send.
 */
export function Propose({ kind, payload, children, onSent }: { kind: ChangeKind; payload: object | null; children?: ReactNode; onSent?: () => void }) {
  const { run, busy, error } = useAct();
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const [seen, setSeen] = useState<{ key: string; prices: Pair | null; error: string | null } | null>(null);
  const key = payload && JSON.stringify(payload);
  const priced = kind !== 'LIMITS' && kind !== 'WRONG_AMOUNT' && kind !== 'SUPPLIER_REFUSED';
  useEffect(() => {
    if (!key) return;
    setSent(false);
    let live = true;
    const t = setTimeout(() => {
      send<{ prices: Pair | null }>('changes/preview', { kind, payload: JSON.parse(key) })
        .then(r => { if (live) setSeen({ key, prices: r.prices, error: null }); }, e => { if (live) setSeen({ key, prices: null, error: message(e) }); });
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [kind, key]);
  const ready = seen !== null && seen.key === key && !seen.error;
  if (sent) return <p className="good" role="status" style={{ fontWeight: 500 }}>انبعث. يتطبّق أول ما يوافق شخص ثاني.</p>;
  if (!key) return children ?? null;
  return (
    <div className="box">
      {priced && seen?.prices && <div style={{ opacity: ready ? 1 : .5 }}><Prices rows={seen.prices.before} now={seen.prices.after} /></div>}
      <label className="field"><span>علاش؟ (اختياري)</span><input value={note} maxLength={300} onChange={e => setNote(e.target.value)} /></label>
      <div className="wrapline">
        <button type="button" className="btn" disabled={busy || !ready} onClick={() => run('changes', { kind, payload: JSON.parse(key), note: note || null }, () => { setSent(true); setNote(''); onSent?.(); })}>ابعث للموافقة</button>
        <span className="muted small">ما يتغيّر شي لين يوافق شخص ثاني.</span>
      </div>
      <Err>{error ?? (seen?.key === key ? seen.error : null)}</Err>
    </div>
  );
}

export function ThemeButton() {
  const flip = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* storage is blocked */ }
  };
  return <button type="button" className="icon" onClick={flip} aria-label="بدّل بين الداكن والفاتح"><Sun size={21} className="on-dark" /><Moon size={21} className="on-light" /></button>;
}

/** Closes the phone menu after a link in it is used. */
export function Menu({ children, head }: { children: ReactNode; head: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details className="menu" ref={ref}>
      <summary aria-label="القائمة">{head}</summary>
      <div onClick={e => { if ((e.target as HTMLElement).closest('a')) ref.current!.open = false; }}>{children}</div>
    </details>
  );
}
