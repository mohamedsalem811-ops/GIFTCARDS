import type { CategoryView, ProductFullView } from '@leptis/contracts';
import type { Metadata } from 'next';
import { Switch } from '@/components/act';
import { ProductMargin } from '@/components/prices';
import { Picture, ProductForm, Values } from '@/components/product';
import { Note, Panel } from '@/components/ui';
import { productProblem, region } from '@/lib/format';
import { get } from '@/lib/server';

export const metadata: Metadata = { title: 'منتج' };
export default async function Product({ params }: PageProps<'/products/[id]'>) {
  const { product: p, categories } = await get<{ product: ProductFullView; categories: CategoryView[] }>(`products/${encodeURIComponent((await params).id)}`);
  return (
    <>
      <div className="top"><h1><bdi dir="ltr">{p.name}</bdi></h1><span className="muted">{region(p.region).name}</span></div>
      <div className="cols">
        <div className="stack">
          {p.problems.length > 0 && <Note>{p.isActive ? 'معروض للناس وهو ناقص: ' : 'قبل ما ينعرض كمّل: '}<b>{p.problems.map(x => productProblem[x]).join('، ')}</b></Note>}
          <Panel title="التفاصيل"><ProductForm key={`${p.id}`} p={p} categories={categories} /></Panel>
        </div>
        <div className="stack">
          <Panel title="في المتجر">
            <div className="line"><span className="grow"><b>{p.isActive ? 'معروض' : 'مخفي'}</b><br /><span className="muted small">{p.isActive ? 'الزبائن يشوفوا فيه' : 'محد يشوفه غيركم'}</span></span><Switch on={p.isActive} path={`products/${p.id}`} field="isActive" label="اعرضه في المتجر" disabled={!p.isActive && p.problems.length > 0} /></div>
          </Panel>
          <Panel title="الصورة"><Picture p={p} /></Panel>
          <Panel title="القيم"><Values p={p} /></Panel>
          <Panel title="الهامش"><ProductMargin id={p.id} now={p.marginBps} name="هامش المنتج هذا" /></Panel>
        </div>
      </div>
    </>
  );
}
