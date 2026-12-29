import type { ProductView } from '@leptis/contracts';
import { Globe } from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { lyd, region } from '@/lib/format';

export function Mark({ size }: { size: number }) {
  const turn = 'rotate(-7 22 23)';
  return (
    <svg aria-hidden="true" viewBox="0 0 48 40" width={Math.round(size * 1.2)} height={size}>
      <rect className="back-card" x="9" y="5" width="34" height="23" rx="5" fill="var(--inv)" transform="rotate(12 26 16)" />
      <rect x="4" y="11" width="36" height="25" rx="5.5" fill="#FF6B35" transform={turn} />
      <path d="M10 16.6H34" stroke="#1A0A03" strokeWidth="3" strokeLinecap="round" transform={turn} />
      <path d="M16 36V27.5A6 6 0 0 1 28 27.5V36Z" fill="#1A0A03" transform={turn} />
    </svg>
  );
}

export function Logo({ size = 38 }: { size?: number }) {
  return (
    <Link href="/" className="logo" aria-label="ليبتس كارد، الرئيسية" style={{ gap: Math.round(size * 0.28), fontSize: Math.round(size * 0.74) }}>
      <Mark size={size} />Leptis Card
    </Link>
  );
}

export function CardImg({ k, name = '', className = '', style, eager }: { k: string | null; name?: string; className?: string; style?: CSSProperties; eager?: boolean }) {
  return <img className={`card ${className}`} src={`/cards/${k ?? 'none'}.webp`} width={800} height={506} alt={name && `بطاقة ${name}`} loading={eager ? 'eager' : 'lazy'} style={style} />;
}

export function Where({ code, size = 17 }: { code: string; size?: number }) {
  const r = region(code);
  return (
    <span className="where">
      {r.flag ? <img src={`/flags/${r.flag}.svg`} width={size} height={size} alt="" /> : <Globe size={size} aria-hidden="true" />}
      {r.name}
    </span>
  );
}

const from = (p: ProductView) => (p.fromMinor === null ? 'مش متوفرة توّا' : `من ${lyd(p.fromMinor)} د.ل`);

export function Tile({ p }: { p: ProductView }) {
  return (
    <Link href={`/cards/${p.slug}`} className="tile">
      <span className="tile-box"><Where code={p.region} size={16} /><CardImg k={p.imageKey} name={p.name} className="lift" /></span>
      <span className="tile-text"><b dir="ltr">{p.name}</b><span>{from(p)}</span></span>
    </Link>
  );
}

export function Shelf({ list }: { list: ProductView[] }) {
  return (
    <div className="shelf">
      {list.map(p => (
        <Link key={p.id} href={`/cards/${p.slug}`} className="tile">
          <CardImg k={p.imageKey} name={p.name} />
          <span className="tile-text"><b dir="ltr">{p.name}</b><span>{from(p)}</span></span>
        </Link>
      ))}
    </div>
  );
}

export function Tick({ size }: { size: number }) {
  return (
    <svg className="tick" aria-hidden="true" viewBox="0 0 48 48" width={size} height={size}>
      <circle cx="24" cy="24" r="20" pathLength={1} /><path d="M15 25l6.5 6.5L34 18.5" pathLength={1} />
    </svg>
  );
}

export function Steps({ text }: { text: string | null }) {
  if (!text) return <p className="muted">الخطوات تلقاها مكتوبة على البطاقة.</p>;
  return <ol className="how">{text.split('\n').map(s => <li key={s}>{s}</li>)}</ol>;
}
