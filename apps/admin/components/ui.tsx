import type { PriceRow } from '@leptis/contracts';
import { CircleAlert, CircleCheck, Clock, Info, Minus } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cardSrc, face, lyd } from '@/lib/format';

export function Logo({ size = 28 }: { size?: number }) {
  const turn = 'rotate(-7 22 23)';
  return (
    <span className="logo">
      <svg aria-hidden="true" viewBox="0 0 48 40" width={Math.round(size * 1.2)} height={size}>
        <rect x="9" y="5" width="34" height="23" rx="5" fill="var(--inv)" transform="rotate(12 26 16)" />
        <rect x="4" y="11" width="36" height="25" rx="5.5" fill="#FF6B35" transform={turn} />
        <path d="M10 16.6H34" stroke="#1A0A03" strokeWidth="3" strokeLinecap="round" transform={turn} />
        <path d="M16 36V27.5A6 6 0 0 1 28 27.5V36Z" fill="#1A0A03" transform={turn} />
      </svg>
      Leptis Card
    </span>
  );
}

export function Panel({ title, side, children, id }: { title?: ReactNode; side?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="panel" id={id}>
      {title && <header><h2>{title}</h2>{side !== undefined && side !== false && <span className="muted small">{side}</span>}</header>}
      {children}
    </section>
  );
}

const icons = { ok: CircleCheck, wait: Clock, off: Minus, no: CircleAlert };
export function Tag({ of }: { of: [text: string, tone: keyof typeof icons] | undefined }) {
  if (!of) return null;
  const Icon = icons[of[1]];
  return <span className={`tag ${of[1]}`}><Icon size={17} aria-hidden="true" />{of[0]}</span>;
}

export const Money = ({ minor }: { minor: number }) => <span className="nw num">{lyd(minor)} د.ل</span>;
export const Note = ({ children }: { children: ReactNode }) => <p className="note"><Info size={18} aria-hidden="true" /><span>{children}</span></p>;
export const Thumb = ({ k, small }: { k: string | null; small?: boolean }) =>
  k ? <img className={`thumb ${small ? 'sm' : ''}`} src={cardSrc(k)} width={92} height={58} alt="" loading="lazy" /> : <span className={`thumb ${small ? 'sm' : ''}`} />;

const cell = (v: number | null) => (v === null ? '—' : lyd(v));
/** What customers pay. With `now`, shows the old price next to the new one. */
export function Prices({ rows, now }: { rows: PriceRow[]; now?: PriceRow[] }) {
  const old = now && new Map(rows.map(r => [r.id, r]));
  return (
    <div className="scroll">
      <table className="num">
        <thead><tr><th>البطاقة</th><th className="hide">التكلفة</th>{old && <th>السعر توّا</th>}<th>{old ? 'السعر الجديد' : 'سعر البيع'}</th><th>ربحك</th></tr></thead>
        <tbody>
          {(now ?? rows).map(r => (
            <tr key={r.id}>
              <td><bdi dir="ltr">{r.name} {face(r.faceMinor, r.currency)}</bdi></td>
              <td className="muted hide">{cell(r.costMinor)}</td>
              {old && <td className="muted">{cell(old.get(r.id)?.priceMinor ?? null)}</td>}
              <td><b>{cell(r.priceMinor)}</b></td>
              <td className={r.profitMinor !== null && r.profitMinor < 0 ? 'bad' : 'good'}><b>{cell(r.profitMinor)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pages({ page, pages, path, values }: { page: number; pages: number; path: string; values: Record<string, string> }) {
  if (pages < 2) return null;
  const to = (n: number) => `${path}?${new URLSearchParams({ ...values, page: String(n) })}`;
  return (
    <nav className="pages" aria-label="الصفحات">
      {page > 1 && <Link className="btn line2 sm" href={to(page - 1)}>اللي قبلها</Link>}
      <span className="muted num">{page} من {pages}</span>
      {page < pages && <Link className="btn line2 sm" href={to(page + 1)}>اللي بعدها</Link>}
    </nav>
  );
}
