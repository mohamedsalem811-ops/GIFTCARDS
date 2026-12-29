'use client';
import { Moon, SearchIcon, Snowflake, Sun, Waves } from 'lucide-react';
import Form from 'next/form';
import { usePathname, useSearchParams } from 'next/navigation';
import { type ReactNode, Suspense, useLayoutEffect } from 'react';
import { useFlag } from '@/lib/flags';
import type { Season } from '@/lib/format';
import { useShop } from './shop';

export function BodyClass({ name }: { name: string }) {
  useLayoutEffect(() => {
    document.body.className = name;
    return () => { document.body.className = ''; };
  }, [name]);
  return null;
}

export function ThemeButton() {
  const flip = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* storage is blocked */ }
    dispatchEvent(new Event('lc-theme'));
  };
  return (
    <button type="button" className="icon" onClick={flip} aria-label="بدّل بين الداكن والفاتح">
      <Sun size={22} className="on-dark" /><Moon size={22} className="on-light" />
    </button>
  );
}

export function MotionButton({ season }: { season: Season }) {
  const [on, set] = useFlag(`motion-${season}`);
  if (!season) return null;
  const Icon = season === 'snow' ? Snowflake : Waves;
  const say = season === 'snow' ? (on ? 'وقّف الثلج' : 'رجّع الثلج') : on ? 'هدّي البحر' : 'حرّك البحر';
  return <button type="button" className="icon" onClick={() => set(!on)} aria-label={say} title={say} style={{ color: on ? 'var(--ol)' : 'var(--m)' }}><Icon size={22} /></button>;
}

export function CartCount() {
  const { count } = useShop();
  return count > 0 ? <span className="badge" key={count}><span className="sr">في السلة </span>{count}</span> : null;
}

export function SupportLink({ children, className }: { children: ReactNode; className?: string }) {
  const { supportUrl } = useShop();
  return supportUrl ? <a href={supportUrl} className={className} target="_blank" rel="noreferrer">{children}</a> : null;
}

function LiveSearch() {
  const onStore = usePathname() === '/cards';
  const params = useSearchParams();
  // On the store page the list follows every letter. Elsewhere, Enter opens the store.
  const type = (q: string) => {
    const next = new URLSearchParams(params);
    if (q) next.set('q', q); else next.delete('q');
    history.replaceState(null, '', `/cards${next.size ? `?${next}` : ''}`);
  };
  return (
    <input name="q" type="search" autoComplete="off" enterKeyHint="search" maxLength={60} placeholder="دوّر على بطاقة، لعبة ولا تطبيق" aria-label="دوّر على بطاقة"
      {...(onStore ? { value: params.get('q') ?? '', onChange: e => type(e.target.value) } : {})} key={String(onStore)} />
  );
}

export function Search() {
  return (
    <Form action="/cards" className="search" role="search">
      <SearchIcon size={20} aria-hidden="true" />
      <Suspense fallback={<input name="q" aria-label="دوّر على بطاقة" />}><LiveSearch /></Suspense>
    </Form>
  );
}
