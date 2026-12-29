'use client';
import type { CategoryView, ProductAdminView, ProductFullView, SupplierItemView } from '@leptis/contracts';
import { ChevronLeft, ImageUp } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { count, face, pct, productProblem, region, regions, supplierName, typed, usd } from '@/lib/format';
import { Fail, message, send } from '@/lib/send';
import { Act, Err, Switch, useAct } from './act';
import { Tag, Thumb } from './ui';

export function ProductList({ all }: { all: ProductAdminView[] }) {
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'all' | 'shown' | 'hidden' | 'broken'>('all');
  const tabs = [['all', 'الكل', () => true], ['shown', 'معروضة', (p: ProductAdminView) => p.isActive], ['hidden', 'مخفية', (p: ProductAdminView) => !p.isActive], ['broken', 'ناقصة', (p: ProductAdminView) => p.problems.length > 0]] as const;
  const test = tabs.find(t => t[0] === tab)![2];
  const words = q.trim().toLowerCase();
  const rows = all.filter(p => test(p) && (!words || `${p.name} ${p.search} ${region(p.region).name}`.toLowerCase().includes(words)));
  return (
    <>
      <div className="find"><form onSubmit={e => e.preventDefault()}><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="دوّر على منتج" aria-label="دوّر على منتج" /></form>
        <div className="picks">{tabs.map(([k, name, f]) => <button key={k} type="button" className="pick" aria-pressed={tab === k} onClick={() => setTab(k)}>{name}<span className="muted num">{all.filter(f).length}</span></button>)}</div></div>
      <section className="panel">
        {rows.length === 0 ? <p className="empty">ما لقينا شي.</p> : <div className="lines">{rows.map(p => (
          <Link key={p.id} href={`/products/${p.id}`} className="line row-link">
            <Thumb k={p.imageKey} /><span className="grow"><b><bdi dir="ltr">{p.name}</bdi></b><br /><span className="muted small">{region(p.region).name}، {count(p.values, 'قيمة', 'قيمتين', 'قيم')}، هامش {p.effectiveMarginBps === null ? 'مش محدّد' : pct(p.effectiveMarginBps)}</span>{p.problems.length > 0 && <><br /><span className="small bad">{p.problems.map(x => productProblem[x]).join('، ')}</span></>}</span>
            <Tag of={p.isActive ? ['معروض', 'ok'] : ['مخفي', 'off']} /><ChevronLeft size={18} style={{ color: 'var(--m)' }} aria-hidden="true" />
          </Link>
        ))}</div>}
      </section>
    </>
  );
}

/** Draws the picture again at the shop's size. This also drops hidden data such as the place where it was taken. */
async function shrink(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [800, 506];
  const k = Math.max(800 / img.width, 506 / img.height);
  const [w, h] = [img.width * k, img.height * k];
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#FFF';
  g.fillRect(0, 0, 800, 506);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (800 - w) / 2, (506 - h) / 2, w, h);
  for (const quality of [.88, .75, .6]) {
    const url = canvas.toDataURL('image/webp', quality);
    if (!url.startsWith('data:image/webp')) throw new Fail('BAD_IMAGE'); // a browser that cannot write WebP
    const data = url.slice(url.indexOf(',') + 1);
    if (data.length < 500_000) return data;
  }
  throw new Fail('BAD_IMAGE');
}

export function Picture({ p }: { p: ProductFullView }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { imageKey } = await send<{ imageKey: string }>('images', { data: await shrink(file).catch(e => { throw e instanceof Fail ? e : new Fail('BAD_IMAGE'); }) });
      await send(`products/${p.id}`, { imageKey });
      router.refresh();
    } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div style={{ maxWidth: 300 }}>{p.imageKey ? <Thumbnail k={p.imageKey} /> : <p className="empty" style={{ background: 'var(--tl)', borderRadius: 14 }}>مازال ما فيش صورة</p>}</div>
      <label className="btn line2" style={{ justifySelf: 'start', cursor: 'pointer', opacity: busy ? .5 : 1 }}><ImageUp size={19} />{busy ? 'نرفعو فيها…' : p.imageKey ? 'بدّل الصورة' : 'حط صورة'}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr" disabled={busy} onChange={e => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label>
      <span className="muted small">نقصّوها على مقاس البطاقة 800×506.</span>
      <Err>{error}</Err>
    </div>
  );
}
const Thumbnail = ({ k }: { k: string }) => <img src={k.startsWith('u-') ? `/api/v1/images/${k}` : `/cards/${k}.webp`} alt="صورة البطاقة" style={{ width: '100%', borderRadius: 14, boxShadow: '0 0 0 1px var(--ring)' }} />;

export function ProductForm({ p, categories }: { p: ProductFullView; categories: CategoryView[] }) {
  const first = { name: p.name, category: p.category, search: p.search, color: p.color ?? '', aboutAr: p.aboutAr ?? '', redeemAr: p.redeemAr ?? '', termsAr: p.termsAr ?? '', sort: String(p.sort) };
  const [v, set] = useState(first);
  const [saved, setSaved] = useState(false);
  const { run, busy, error } = useAct();
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { target: { value: string } }) => { setSaved(false); set(o => ({ ...o, [k]: e.target.value })); } });
  const changed = (Object.keys(v) as (keyof typeof v)[]).filter(k => v[k] !== first[k]);
  const save = () => run(`products/${p.id}`, Object.fromEntries(changed.map(k => [k, k === 'sort' ? typed(v.sort) ?? 0 : k === 'color' ? v.color.toUpperCase() || null : v[k]])), () => setSaved(true));
  return (
    <form className="stack" style={{ gap: 16 }} onSubmit={e => { e.preventDefault(); save(); }}>
      <div className="grid2">
        <label className="field"><span>الاسم</span><input dir="ltr" required minLength={2} maxLength={60} {...bind('name')} /></label>
        <label className="field"><span>القسم</span><select {...bind('category')}>{categories.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
        <label className="field"><span>ترتيبه في المتجر</span><input inputMode="numeric" {...bind('sort')} /></label>
        <label className="field"><span>لون الصفحة</span><input dir="ltr" pattern="#[0-9A-Fa-f]{6}" placeholder="#00439C" {...bind('color')} /><small>غامق، باش الكتابة البيضاء تبان</small></label>
      </div>
      <label className="field"><span>كلمات البحث</span><input maxLength={300} {...bind('search')} /><small>كيف يكتبوها الناس بالعربي</small></label>
      <label className="field"><span>نبذة</span><textarea rows={2} maxLength={600} {...bind('aboutAr')} /></label>
      <label className="field"><span>طريقة الاستعمال</span><textarea rows={4} maxLength={1500} {...bind('redeemAr')} /><small>كل خطوة في سطر</small></label>
      <label className="field"><span>الشروط</span><textarea rows={2} maxLength={1500} {...bind('termsAr')} /></label>
      <p className="muted small">الاسم والنصوص مشتركة بين كل مناطق {p.name}.</p>
      <div className="wrapline"><button className="btn" disabled={busy || changed.length === 0}>احفظ</button>{saved && changed.length === 0 && <span className="good" role="status">انحفظ</span>}</div>
      <Err>{error}</Err>
    </form>
  );
}

export function Values({ p }: { p: ProductFullView }) {
  return (
    <div className="lines">
      {p.variants.map(v => (
        <div key={v.id} className="line"><span className="grow"><b><bdi dir="ltr">{v.minMinor === v.maxMinor ? face(v.minMinor, v.currency) : `${face(v.minMinor, v.currency)} – ${face(v.maxMinor, v.currency)}`}</bdi></b><br />
          <span className="muted small">{v.sources.length ? v.sources.map(s => `${supplierName(s.supplier)}${s.inStock ? '' : ' (كمّلت)'}`).join('، ') : 'بلا مورّد'}{v.stock > 0 && `، ${v.stock} في مخزوننا`}</span></span>
          <Switch on={v.isActive} path={`variants/${v.id}`} label={`${face(v.minMinor, v.currency)}`} /></div>
      ))}
    </div>
  );
}

const group = (i: SupplierItemView) => i.name.replace(/\s*[\d.,]+\s*[A-Z]{3}$/, '').trim();
type Brand = { brandId: string; name: string };
/** The supplier's new cards, one block for each brand, added together. */
export function Fresh({ items, brands, categories }: { items: SupplierItemView[]; brands: Brand[]; categories: CategoryView[] }) {
  const groups = useMemo(() => {
    const m = new Map<string, SupplierItemView[]>();
    for (const i of items) { const k = `${i.supplier}|${group(i)}`; m.set(k, [...(m.get(k) ?? []), i]); }
    for (const list of m.values()) list.sort((a, b) => a.minMinor - b.minMinor);
    return [...m.entries()];
  }, [items]);
  if (!groups.length) return <p className="muted">ما في بطاقات جديدة.</p>;
  return <div className="lines">{groups.map(([k, list]) => <FreshOne key={k} name={k.split('|')[1]!} items={list} brands={brands} categories={categories} />)}</div>;
}
function FreshOne({ name, items, brands, categories }: { name: string; items: SupplierItemView[]; brands: Brand[]; categories: CategoryView[] }) {
  const router = useRouter();
  const guess = brands.find(b => name.toLowerCase().startsWith(b.name.toLowerCase()));
  const [open, setOpen] = useState(false);
  const [brand, setBrand] = useState(guess?.brandId ?? '');
  const [title, setTitle] = useState(name);
  const [category, setCategory] = useState(categories[0]?.code ?? '');
  const [where, setWhere] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      let productId = '';
      let target: object = brand ? { id: brand } : { name: title, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), category };
      for (const i of items) {
        ({ productId } = await send<{ productId: string }>('supplier/items', { supplier: i.supplier, sku: i.sku, region: where, brand: target }));
        // The first card made the brand. The others join it.
        if (!('id' in target)) target = { id: (await brandOf(productId)) };
      }
      router.push(`/products/${productId}`);
    } catch (e) { setError(message(e)); router.refresh(); }
    setBusy(false);
  };
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="line"><span className="grow"><b><bdi dir="ltr">{name}</bdi></b><br /><span className="muted small"><bdi dir="ltr">{items.map(i => face(i.minMinor, i.currency)).join('، ')}</bdi></span></span><button type="button" className="btn line2 sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'سكّر' : 'ضيفها'}</button></div>
      {open && (
        <form className="box" onSubmit={e => { e.preventDefault(); void add(); }}>
          <div className="grid2">
            <label className="field"><span>الماركة</span><select value={brand} onChange={e => setBrand(e.target.value)}><option value="">ماركة جديدة</option>{brands.map(b => <option key={b.brandId} value={b.brandId}>{b.name}</option>)}</select></label>
            <label className="field"><span>المنطقة</span><select required value={where} onChange={e => setWhere(e.target.value)}><option value="" disabled>اختارها</option>{Object.entries(regions).map(([c, r]) => <option key={c} value={c}>{r.name}</option>)}</select><small>من شروط المورّد، مش بالتخمين</small></label>
            {!brand && <><label className="field"><span>اسم الماركة</span><input dir="ltr" required minLength={2} maxLength={60} value={title} onChange={e => setTitle(e.target.value)} /></label><label className="field"><span>القسم</span><select value={category} onChange={e => setCategory(e.target.value)}>{categories.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label></>}
          </div>
          <div className="wrapline"><button className="btn" disabled={busy}>{busy ? 'نضيفو فيها…' : 'ضيفها مخفية'}</button><span className="muted small">بعدها تكمّل الصورة والنصوص، وتعرضها.</span></div>
          <Err>{error}</Err>
        </form>
      )}
    </div>
  );
}
async function brandOf(productId: string): Promise<string> {
  const r = await fetch(`/api/products/${productId}`);
  if (!r.ok) throw new Fail('SERVER');
  return ((await r.json()) as { product: { brandId: string } }).product.brandId;
}

export function CostChanges({ items }: { items: SupplierItemView[] }) {
  return (
    <div className="lines">
      {items.map(i => (
        <div key={i.sku} className="line"><span className="grow"><b><bdi dir="ltr">{i.name}</bdi></b><br /><span className="muted small num">التكلفة: <bdi dir="ltr">{i.costRatio ? usd(i.minMinor * Number(i.costRatio)) : '—'}</bdi>، والمورّد يقول <b><bdi dir="ltr">{usd(i.minMinor * Number(i.pendingCostRatio))}</bdi></b></span></span>
          <Act path="supplier/cost" body={{ supplier: i.supplier, sku: i.sku, costRatio: i.pendingCostRatio }} className="btn line2 sm" sure="سألت المورّد وأكّد التكلفة هذي؟">صحيحة</Act></div>
      ))}
    </div>
  );
}

export function MinBalance({ code, cents }: { code: string; cents: number }) {
  const { run, busy, error } = useAct();
  const [text, set] = useState(cents ? String(cents / 100) : '');
  const n = typed(text || '0');
  return (
    <form className="wrapline" style={{ alignItems: 'end' }} onSubmit={e => { e.preventDefault(); if (n !== null) run(`supplier/${code}/min-balance`, { cents: Math.round(n * 100) }); }}>
      <label className="field" style={{ flex: '1 1 160px' }}><span>نبّهني لو الرصيد أقل من</span><span className="with"><input inputMode="decimal" value={text} onChange={e => set(e.target.value)} placeholder="500" /><i>USD</i></span></label>
      <button className="btn line2" disabled={busy || n === null || Math.round(n * 100) === cents}>احفظ</button><Err>{error}</Err>
    </form>
  );
}
