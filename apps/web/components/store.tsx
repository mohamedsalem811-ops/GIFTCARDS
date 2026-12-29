'use client';
import type { ProductView } from '@leptis/contracts';
import { Clapperboard, Gamepad2, Globe, LayoutGrid, SearchX, Smartphone } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import { region } from '@/lib/format';
import { Tile } from './ui';

const categories = [['', LayoutGrid, 'كل البطاقات'], ['games', Gamepad2, 'ألعاب'], ['apps', Smartphone, 'تطبيقات'], ['media', Clapperboard, 'أفلام وموسيقى']] as const;
/** The same letter is written in several ways. */
const plain = (s: string) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[ً-ْ]/g, '').trim();

export function Store({ all }: { all: ProductView[] }) {
  const params = useSearchParams();
  const [c, r, q] = [params.get('c') ?? '', params.get('r') ?? '', params.get('q') ?? ''];
  const set = (next: Record<string, string>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v); else p.delete(k);
    history.replaceState(null, '', `/cards${p.size ? `?${p}` : ''}`);
  };
  const places = useMemo(() => [...new Set(all.map(p => p.region))].filter(x => x !== 'GLOBAL'), [all]);
  const words = plain(q).split(/\s+/).filter(Boolean);
  const hits = all.filter(p => (!c || p.category === c) && (!r || p.region === r || p.region === 'GLOBAL') && words.every(w => plain(`${p.name} ${p.searchText}`).includes(w)));
  return (
    <>
      <h1 className="title desk">كل البطاقات</h1>
      <p aria-live="polite" className="muted desk">عدد البطاقات: {hits.length}</p>
      <div className="store">
        <aside className="filters" aria-label="التصفية">
          <h2>القسم</h2>
          <div className="list">
            {categories.map(([k, Icon, text]) => <button key={k} type="button" className="pick cat" aria-pressed={c === k} onClick={() => set({ c: k })}><Icon size={20} />{text}</button>)}
          </div>
          {places.length > 1 && (
            <>
              <h2>منطقة حسابك</h2>
              <div className="list">
                <button type="button" className="pick" aria-pressed={!r} onClick={() => set({ r: '' })}><Globe size={20} />كل المناطق</button>
                {places.map(k => <button key={k} type="button" className="pick" aria-pressed={r === k} onClick={() => set({ r: k })}>{region(k).flag && <img src={`/flags/${region(k).flag}.svg`} width={20} height={20} alt="" />}{region(k).name}</button>)}
              </div>
            </>
          )}
        </aside>
        <div className="grow">
          <div className="tiles">{hits.map(p => <Tile key={p.id} p={p} />)}</div>
          {hits.length === 0 && (
            <div className="none"><SearchX size={38} /><b>ما لقيناش بطاقة بالوصف هذا</b><p>جرّب اسم ثاني، ولا امسح التصفية.</p><button type="button" className="btn inv" onClick={() => set({ c: '', r: '', q: '' })}>امسح التصفية</button></div>
          )}
        </div>
      </div>
    </>
  );
}
