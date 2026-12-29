import type { CategoryView, SupplierItemView, SupplierView } from '@leptis/contracts';
import type { Metadata } from 'next';
import { Act, Switch } from '@/components/act';
import { CostChanges, Fresh, MinBalance } from '@/components/product';
import { Note, Panel } from '@/components/ui';
import { ago, cards, supplierName, usd } from '@/lib/format';
import { get } from '@/lib/server';

export const metadata: Metadata = { title: 'المورّد' };
export default async function Supplier() {
  const v = await get<{ suppliers: SupplierView[]; fresh: SupplierItemView[]; costs: SupplierItemView[]; brands: { brandId: string; name: string }[]; categories: CategoryView[] }>('supplier');
  return (
    <>
      <div className="top"><h1>المورّد</h1></div>
      <div className="cols">
        <div className="stack">
          {v.costs.length > 0 && <Panel title="تكلفة هبطت واجد" side={v.costs.length}><p className="muted small" style={{ marginBottom: 8 }}>مازلنا نبيعو على التكلفة القديمة لين تتأكد من المورّد.</p><CostChanges items={v.costs} /></Panel>}
          <Panel title="بطاقات جديدة" side={v.fresh.length || undefined}><Fresh items={v.fresh} brands={v.brands} categories={v.categories} /></Panel>
        </div>
        <div className="stack">
          {v.suppliers.map(s => (
            <Panel key={s.code} title={supplierName(s.code)} side={cards(s.items)}>
              <div className="stack" style={{ gap: 16 }}>
                {s.lastError && <Note>آخر مزامنة فشلت: <bdi dir="ltr">{s.lastError}</bdi></Note>}
                <dl className="kv"><dt>الرصيد</dt><dd className="num"><b className={s.balanceCents !== null && s.balanceCents < s.minBalanceCents ? 'bad' : ''}><bdi dir="ltr">{s.balanceCents === null ? '—' : usd(s.balanceCents)}</bdi></b></dd><dt>آخر مزامنة ناجحة</dt><dd>{ago(s.lastSyncAt)}</dd></dl>
                <Act path={`supplier/${s.code}/sync`} className="btn line2">زامن توّا</Act>
                <MinBalance code={s.code} cents={s.minBalanceCents} />
                <div className="line"><span className="grow"><b>الشراء منه</b><br /><span className="muted small">لو وقّفته نجربو مورّد ثاني</span></span><Switch on={s.isEnabled} path="switches" field="open" extra={{ target: `supplier:${s.code}` }} label="الشراء من المورّد هذا" sure="وقّفه" /></div>
              </div>
            </Panel>
          ))}
        </div>
      </div>
    </>
  );
}
