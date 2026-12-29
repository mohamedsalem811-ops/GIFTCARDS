import type { AuditView, Page } from '@leptis/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Pages, Panel } from '@/components/ui';
import { changeLines, kindNames } from '@/lib/change';
import { launchItems, supplierName, usd, when } from '@/lib/format';
import { get, query } from '@/lib/server';

export const metadata: Metadata = { title: 'السجل' };
const names: Record<string, string> = {
  'settings.change': 'تغيير إعدادات', 'rate.set': 'سعر صك جديد', 'rate.dismiss': 'رفض سعر جديد', 'margin.category': 'هامش قسم', 'margin.product': 'هامش منتج', 'method.fee': 'عمولة دفع', 'method.switch': 'تشغيل طريقة دفع',
  'method.order': 'ترتيب طرق الدفع', 'method.fetch': 'جلب طرق الدفع', 'change.request': 'طلب تغيير', 'change.approve': 'موافقة على تغيير', 'change.reject': 'رفض ولا سحب تغيير', 'refund.approve': 'موافقة على مرتجع', 'refund.sent': 'إرسال مرتجع',
  'supplier.map': 'بطاقة من المورّد', 'supplier.cost': 'قبول تكلفة جديدة', 'supplier.refused': 'تأكيد رفض المورّد', 'supplier.ask-again': 'سؤال المورّد مرة ثانية', 'supplier.min-balance': 'حد تنبيه المورّد', 'payment.recheck': 'سؤال Ezone مرة ثانية',
  'payment.wrong-amount': 'تسجيل مبلغ غلط', 'product.change': 'تعديل منتج', 'product.value': 'تشغيل قيمة', 'image.add': 'رفع صورة', 'customer.block': 'حظر زبون', 'customer.unblock': 'فك حظر زبون', switch: 'زر الإيقاف', 'launch.confirm': 'تأكيد بند إطلاق',
  'launch.open': 'فتح المتجر', 'staff.login': 'دخول للوحة', 'staff.invite': 'دعوة شخص', 'staff.ready': 'حساب جاهز', 'staff.reset': 'إعادة ضبط حساب', 'staff.change': 'تغيير حساب',
};
const id = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;

/** Only what is different, because a settings row holds every value. */
function Detail({ r }: { r: AuditView }) {
  const { before, after, ...rest } = r.data as { before?: Record<string, unknown>; after?: Record<string, unknown> };
  if (before && after && typeof before === 'object' && typeof after === 'object' && !Array.isArray(before)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    const pick = (o: Record<string, unknown>) => Object.fromEntries(keys.filter(k => k in o).map(k => [k, o[k]]));
    return <>{changeLines(pick(before), pick(after)).map(l => <span key={l.name} style={{ display: 'block' }}>{l.name}: {l.now === null ? l.old : <>{l.old !== null && <s className="muted">{l.old}</s>} <b>{l.now}</b></>}</span>)}</>;
  }
  if (r.action === 'supplier.min-balance') return <><s className="muted">{usd(Number(before))}</s> <b>{usd(Number(after))}</b></>;
  if (r.action === 'switch') return <>{r.data.open ? 'تشغيل' : 'إيقاف'}</>;
  if (r.action === 'rate.set' || r.action === 'rate.dismiss') return <>{Number(r.data.rateMicro) / 1_000_000} د.ل</>;
  const list = Object.entries(rest).filter(([k, v]) => k !== 'id' && v !== '' && v !== null && !id.test(String(v)));
  return <>{changeLines({}, Object.fromEntries(list)).map(l => <span key={l.name} style={{ display: 'block' }}>{l.name}: {l.now}</span>)}</>;
}
const targets: Record<string, string> = { ezone: 'الدفع عبر Ezone Pay', supplier: 'الشراء من المورّد', pricing: 'السعر', sales: 'البيع', look: 'المظهر الموسمي' };
const target = (r: AuditView) => {
  if (r.action.startsWith('change.')) return [kindNames[r.target?.split(':')[0] as keyof typeof kindNames] ?? r.target, r.about].filter(Boolean).join(': ');
  if (r.action === 'launch.confirm') return launchItems[r.target ?? '']?.[0] ?? r.target;
  if (r.action === 'image.add' || r.action === 'staff.login' || r.action === 'staff.ready') return null; // the name beside it already says it
  return r.about ?? targets[r.target ?? ''] ?? r.target?.replace(/^(supplier:)?simulated/, supplierName('simulated'));
};

export default async function Log({ searchParams }: PageProps<'/log'>) {
  const { values, text } = await query(searchParams, ['page', 'actor']);
  const v = await get<Page<AuditView>>(`log?${text}`);
  const { page: _, ...keep } = values;
  return (
    <>
      <div className="top"><h1>السجل</h1>{values.actor && <Link className="link" href="/log">كل الناس</Link>}</div>
      <Panel>
        <p className="muted small" style={{ marginBottom: 10 }}>كل تغيير في المتجر، ومن داره. السجل ما ينمسحش وما يتعدّلش.</p>
        <div className="scroll"><table className="rows"><thead><tr><th>من</th><th>شن صار</th><th>على</th><th>التفاصيل</th><th>متى</th></tr></thead>
          <tbody>{v.rows.map(r => <tr key={r.id}><td><Link className="link" href={`/log?actor=${encodeURIComponent(r.actor)}`}><bdi dir="ltr">{r.actor}</bdi></Link></td><td className="nw">{names[r.action] ?? r.action}</td><td style={{ wordBreak: 'break-word', maxWidth: 220 }}><bdi>{target(r) ?? ''}</bdi></td><td className="small num full" style={{ wordBreak: 'break-word', maxWidth: 320 }}><Detail r={r} /></td><td className="muted small nw">{when(r.at)}</td></tr>)}</tbody></table></div>
      </Panel>
      <Pages page={v.page} pages={v.pages} path="/log" values={keep} />
    </>
  );
}
