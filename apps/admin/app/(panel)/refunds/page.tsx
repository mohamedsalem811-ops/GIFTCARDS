import type { RefundView } from '@leptis/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Act } from '@/components/act';
import { Sent } from '@/components/refund';
import { Money, Note, Panel } from '@/components/ui';
import { refundReason, when } from '@/lib/format';
import { get } from '@/lib/server';

export const metadata: Metadata = { title: 'المرتجعات' };

const Who = ({ r }: { r: RefundView }) => (
  <div className="line"><span className="grow"><b style={{ fontSize: 19 }}><Money minor={r.amountMinor} /></b><br /><span className="muted small">{refundReason[r.reason] ?? r.reason}، {r.name}، <bdi dir="ltr">{r.phone}</bdi></span></span><Link className="link" href={`/orders/${r.orderId}`}><bdi dir="ltr">{r.number}</bdi></Link></div>
);

export default async function Refunds() {
  const [open, done] = await Promise.all([get<RefundView[]>('refunds'), get<RefundView[]>('refunds?done=1')]);
  const at = (s: RefundView['step']) => open.filter(r => r.step === s);
  return (
    <>
      <div className="top"><h1>المرتجعات</h1></div>
      <div className="stack">
        <Note>شخص يوافق، وشخص ثاني يرجّع الفلوس من لوحة Ezone ويكتب رقم العملية هنا. اللي يختار رصيد المتجر توصله فلوسه طول.</Note>
        <Panel title="تستنى في الموافقة" side={at('APPROVE').length}>
          {at('APPROVE').length === 0 ? <p className="muted">ما في شي.</p> : <div className="lines">{at('APPROVE').map(r => <div key={r.id} className="stack" style={{ gap: 12 }}><Who r={r} /><Act path={`refunds/${r.id}/approve`} className="btn sm" sure="وافقت على ترجيع المبلغ هذا؟">وافق</Act></div>)}</div>}
        </Panel>
        <Panel title="موافق عليها، ابعثها من Ezone" side={at('SEND').length}>
          {at('SEND').length === 0 ? <p className="muted">ما في شي.</p> : (
            <div className="lines">{at('SEND').map(r => (
              <div key={r.id} className="stack" style={{ gap: 12 }}><Who r={r} /><p className="small">الموافقة: {r.approvedBy}. الدفعة عند Ezone: <bdi dir="ltr" style={{ userSelect: 'all' }}><b>{r.payment}</b></bdi></p>{r.approvedByMe ? <p className="muted small">الموافقة منك، فلازم يبعثها شخص ثاني.</p> : <Sent id={r.id} />}</div>
            ))}</div>
          )}
        </Panel>
        {at('CHOOSE').length > 0 && <Panel title="الزبون مازال ما اختارش كيف ترجع" side={at('CHOOSE').length}><div className="lines">{at('CHOOSE').map(r => <Who key={r.id} r={r} />)}</div></Panel>}
        {done.length > 0 && (
          <Panel title="رجعت">
            <div className="scroll"><table className="rows"><thead><tr><th>المبلغ</th><th>الطلب</th><th>وين</th><th>رقم العملية</th><th>من</th><th>التاريخ</th></tr></thead>
              <tbody>{done.map(r => <tr key={r.id}><td><b><Money minor={r.amountMinor} /></b></td><td><Link className="link" href={`/orders/${r.orderId}`}><bdi dir="ltr">{r.number}</bdi></Link></td><td data-l="وين" className="nw">{r.destination === 'BALANCE' ? 'رصيد المتجر' : 'نفس طريقة الدفع'}</td><td data-l="رقم العملية"><bdi dir="ltr">{r.gatewayRef ?? '—'}</bdi></td><td data-l="من">{r.approvedBy ? `${r.approvedBy} و${r.sentBy}` : 'تلقائي'}</td><td className="nw muted">{when(r.at)}</td></tr>)}</tbody></table></div>
          </Panel>
        )}
      </div>
    </>
  );
}
