import type { OrderFullView } from '@leptis/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Act } from '@/components/act';
import { SupplierRefused, WrongAmount } from '@/components/order';
import { Money, Note, Panel, Tag } from '@/components/ui';
import { attention, face, itemStatus, lyd, orderStatus, payStatus, pct, rate, refundReason, region, sourceStatus, supplierName, usd, when } from '@/lib/format';
import { get, me } from '@/lib/server';

export const metadata: Metadata = { title: 'طلب' };
const step = { CHOOSE: ['الزبون مازال ما اختارش كيف ترجع', 'wait'], APPROVE: ['تستنى في الموافقة', 'wait'], SEND: ['تستنى الإرسال', 'wait'], DONE: ['رجعت', 'ok'] } as const;

export default async function Order({ params }: PageProps<'/orders/[id]'>) {
  const [o, who] = await Promise.all([get<OrderFullView>(`orders/${encodeURIComponent((await params).id)}`), me()]);
  const can = who.role !== 'SUPPORT';
  const wrong = o.payments.find(p => p.status === 'REVIEW');
  const sums = /^MISMATCH paid=(\S+) amount=(\S+)/.exec(o.attention ?? '');
  const waiting = o.items.some(i => i.source.some(s => s.status === 'UNKNOWN' || s.status === 'PROCESSING'));
  return (
    <>
      <div className="top"><h1>طلب <bdi dir="ltr">{o.number}</bdi></h1><Tag of={o.refunds.length > 0 && (o.status === 'COMPLETED' || o.status === 'EXPIRED') ? ['فيها مرتجع', 'off'] : orderStatus[o.status]} /></div>
      <div className="cols">
        <div className="stack">
          {o.attention && <Note><b>{attention[o.attention.split(' ')[0]!] ?? o.attention}.</b>{sums && <> المدفوع عند Ezone {sums[1]} د.ل، ومبلغ الرابط {sums[2]} د.ل، والطلب {lyd(o.totalMinor)} د.ل.</>}</Note>}
          {can && wrong && (
            <Panel title="الدفعة هذي مش مطابقة">
              <p className="muted" style={{ marginBottom: 14 }}>دوّر على <bdi dir="ltr"><b>{wrong.reference}</b></bdi> في لوحة Ezone. لو صلّحوها اسألهم مرة ثانية من هنا.</p>
              <div className="stack" style={{ gap: 18 }}><Act path={`payments/${wrong.id}/recheck`}>اسأل Ezone مرة ثانية</Act><WrongAmount attemptId={wrong.id} /></div>
            </Panel>
          )}
          <Panel title="البطاقات" side={can && waiting && <Act path={`orders/${o.id}/ask-again`} className="btn line2 sm">اسأل المورّد توّا</Act>}>
            <div className="lines">
              {o.items.map(i => (
                <div key={i.id}>
                  <div className="line"><span className="grow"><b><bdi dir="ltr">{i.name} {face(i.faceMinor, i.currency)}</bdi></b><br /><span className="muted small">{region(i.region).name}{i.opened > 0 ? `، انفتح الكود ${when(i.openedAt!)}` : i.status === 'DELIVERED' ? '، الكود مازال ما انفتحش' : ''}</span></span><Tag of={itemStatus[i.status]} /><b><Money minor={i.priceMinor} /></b></div>
                  {i.source.map(s => (
                    <div key={s.reference} className="small" style={{ marginTop: 8 }}>
                      <span className="wrapline"><span className="muted">{supplierName(s.supplier)}</span><Tag of={sourceStatus[s.status]} />{s.costCents !== null && <span className="muted">التكلفة <bdi dir="ltr">{usd(s.costCents)}</bdi></span>}</span>
                      <span className="muted">رقم الشراء: <bdi dir="ltr" style={{ userSelect: 'all' }}>{s.reference}</bdi></span>
                      {can && ['SENT', 'UNKNOWN', 'PROCESSING'].includes(s.status) && i.status === 'PROCESSING' && <div style={{ marginTop: 10 }}><SupplierRefused itemId={i.id} /></div>}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </Panel>
          {o.refunds.length > 0 && <Panel title="المرتجعات"><div className="lines">{o.refunds.map(r => <div key={r.id} className="line"><span className="grow"><b><Money minor={r.amountMinor} /></b><br /><span className="muted small">{refundReason[r.reason] ?? r.reason}{r.destination === 'BALANCE' ? '، لرصيده في المتجر' : r.destination === 'GATEWAY' ? '، بنفس طريقة الدفع' : ''}</span></span><Tag of={[...step[r.step]]} />{can && (r.step === 'APPROVE' || r.step === 'SEND') && <Link className="btn line2 sm" href="/refunds">افتحها</Link>}</div>)}</div></Panel>}
        </div>
        <div className="stack">
          <Panel title="الزبون">
            <dl className="kv"><dt>الاسم</dt><dd>{o.name}</dd><dt>التليفون</dt><dd><bdi dir="ltr">{o.phone}</bdi></dd>{o.giftPhone && <><dt>هدية لـ</dt><dd><bdi dir="ltr">{o.giftPhone}</bdi></dd></>}</dl>
            <Link className="link" style={{ display: 'inline-block', marginTop: 12 }} href={`/customers?q=${encodeURIComponent(o.phone)}`}>كل طلباته</Link>
          </Panel>
          <Panel title="الحساب">
            <dl className="kv num"><dt>المجموع</dt><dd><b><Money minor={o.totalMinor} /></b></dd><dt>سعر الدولار</dt><dd>{rate(o.rateMicro)}</dd><dt>العمولة</dt><dd>{pct(o.feeBps)}</dd><dt>انطلب</dt><dd>{when(o.at)}</dd><dt>اندفع</dt><dd>{o.paidAt ? when(o.paidAt) : 'مازال'}</dd></dl>
          </Panel>
          <Panel title="محاولات الدفع">
            {o.payments.length === 0 ? <p className="muted">{o.paidAt ? 'اندفع من رصيد المتجر.' : 'مازال ما فتحش صفحة الدفع.'}</p> : (
              <div className="lines">{o.payments.map(p => <div key={p.id} className="line"><span className="grow"><bdi dir="ltr"><b>{p.reference}</b></bdi><br /><span className="muted small">{p.method ?? 'Ezone Pay'}، {when(p.at)}</span></span><Tag of={payStatus[p.status]} /></div>)}</div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
