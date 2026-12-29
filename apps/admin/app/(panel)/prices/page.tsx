import type { AttentionView, OverviewView, PricingView } from '@leptis/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Act } from '@/components/act';
import { Categories, Fees, Numbers, Rate } from '@/components/prices';
import { Note, Panel, Prices, Tag } from '@/components/ui';
import { ago, count, pct, rate, region, when } from '@/lib/format';
import { get } from '@/lib/server';

export const metadata: Metadata = { title: 'الأسعار' };
const status: Record<string, [string, 'ok' | 'wait' | 'off' | 'no']> = { APPLIED: ['مطبّق', 'ok'], HELD: ['هبوط كبير، يستنى', 'wait'], PAUSED: ['ارتفاع كبير، وقّف البيع', 'no'], REJECTED: ['مرفوض', 'off'] };

export default async function Page() {
  const [v, over] = await Promise.all([get<PricingView>('pricing'), get<OverviewView>('overview')]);
  const wait: AttentionView['rate'] = over.attention.rate;
  const s = v.settings;
  return (
    <>
      <div className="top"><h1>الأسعار</h1>{v.pending.length > 0 && <Link className="link" href="/approvals">{count(v.pending.length, 'تغيير', 'تغييرين', 'تغييرات')} في الموافقات</Link>}</div>
      <div className="cols">
        <div className="stack">
          {wait && (
            <Panel title={`سعر جديد: ${rate(wait.rateMicro)} د.ل`}>
              <p style={{ marginBottom: 14 }}>{wait.status === 'PAUSED' ? 'السعر ارتفع أكثر من الحد، فالبيع واقف لين تقرّر.' : 'السعر هبط أكثر من الحد، فمازلنا نبيعو بالسعر القديم.'}</p>
              <div className="wrapline" style={{ alignItems: 'flex-start' }}><Act path="rate" body={{ rateMicro: wait.rateMicro }} className="btn">السعر صحيح، ابعثه للموافقة</Act><Act path={`rate/${wait.id}/dismiss`} sure={wait.status === 'PAUSED' ? 'البيع يرجع بالسعر القديم. متأكد إن السعر الجديد غلط؟' : 'نخلّو السعر القديم؟'}>السعر غلط، سيبه</Act></div>
            </Panel>
          )}
          <Panel title="الهامش والحدود">
            <Numbers key={JSON.stringify(s)} kind="PRICING" fields={[
              { key: 'marginBps', label: 'هامش الربح العام', unit: 'pct', now: s.marginBps, hint: 'من سعر البيع' },
              { key: 'bufferBps', label: 'هامش الأمان', unit: 'pct', now: s.bufferBps, hint: 'يغطّي حركة السعر الصغيرة' },
              { key: 'maxDropBps', label: 'أقصى هبوط تلقائي', unit: 'pct', now: s.maxDropBps, hint: 'أكثر منه يستنى موافقة' },
              { key: 'maxRiseBps', label: 'أقصى ارتفاع تلقائي', unit: 'pct', now: s.maxRiseBps, hint: 'أكثر منه يوقف البيع' },
              { key: 'warnAfterHours', label: 'نبّهني لو السعر أقدم من', unit: 'hour', now: s.warnAfterHours },
              { key: 'stopAfterHours', label: 'وقّف البيع لو السعر أقدم من', unit: 'hour', now: s.stopAfterHours },
              { key: 'maxCostDropBps', label: 'أقصى هبوط لتكلفة المورّد', unit: 'pct', now: s.maxCostDropBps, hint: 'أكثر منه تراجعه أنت' },
              { key: 'priceHoldMinutes', label: 'تثبيت السعر للزبون', unit: 'min', now: s.priceHoldMinutes, hint: 'من 5 لـ 60' },
            ]} />
          </Panel>
          <Panel title="أسعار البيع توّا" side="أول 10 منتجات"><Prices rows={v.prices} /></Panel>
          <Panel title="حدود البيع" side="خلال 24 ساعة">
            <Numbers key={JSON.stringify(v.limits)} kind="LIMITS" fields={[
              { key: 'storeDailyCapMinor', label: 'سقف المتجر كله', unit: 'lyd', now: v.limits.storeDailyCapMinor, canBeEmpty: true },
              { key: 'guestDailyLimitMinor', label: 'الزبون بلا حساب', unit: 'lyd', now: v.limits.guestDailyLimitMinor, canBeEmpty: true },
              { key: 'verifiedDailyLimitMinor', label: 'الزبون برقم مؤكد', unit: 'lyd', now: v.limits.verifiedDailyLimitMinor, canBeEmpty: true },
            ]} />
          </Panel>
        </div>
        <div className="stack">
          <Panel title="سعر الدولار بالصك" side={ago(v.rate.observedAt)}>
            <p style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.4 }} className="num">{v.rate.lastMicro === null ? 'مازال ما فيش سعر' : `${rate(v.rate.lastMicro)} د.ل`}</p>
            {v.rate.reason === 'RATE_TOO_OLD' && <div style={{ margin: '8px 0 14px' }}><Note>السعر قديم واجد، والبيع واقف. اكتب سعر جديد.</Note></div>}
            <Rate now={v.rate} />
            <details className="more" style={{ marginTop: 14 }}><summary>آخر الأسعار</summary><table className="num"><tbody>{v.history.map(h => <tr key={h.id}><td><b>{rate(h.rateMicro)}</b></td><td><Tag of={status[h.status]} /></td><td className="muted small">{h.source === 'manual' ? h.by : h.source}<br />{when(h.at)}</td></tr>)}</tbody></table></details>
          </Panel>
          <Panel title="هامش كل قسم"><Categories list={v.categories} /></Panel>
          {v.ownMargins.length > 0 && <Panel title="منتجات عندها هامش خاص"><div className="lines">{v.ownMargins.map(p => <Link key={p.id} href={`/products/${p.id}`} className="line row-link"><b className="grow"><bdi dir="ltr">{p.name}</bdi></b><span className="muted small">{region(p.region).name}</span><b className="num">{pct(p.marginBps)}</b></Link>)}</div></Panel>}
          <Panel title="عمولات الدفع"><p className="muted small" style={{ marginBottom: 8 }}>السعر يتحسب على أغلى طريقة شغّالة، لأن الزبون يختار بعد ما يشوف السعر.</p><Fees list={v.methods} /></Panel>
        </div>
      </div>
    </>
  );
}
