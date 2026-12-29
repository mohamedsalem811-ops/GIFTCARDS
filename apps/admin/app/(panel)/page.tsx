import type { MethodView, OverviewView, PriceRow } from '@leptis/contracts';
import { Banknote, CheckCheck, CircleCheck, CircleHelp, Circle, PackagePlus, Scale, TriangleAlert, Undo2 } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Switch } from '@/components/act';
import { Look, Margin } from '@/components/overview';
import { Methods, OrderLines } from '@/components/rows';
import { Money, Note, Panel } from '@/components/ui';
import { ago, attention, cards, count, launchItems, lyd, rate, usd } from '@/lib/format';
import { get } from '@/lib/server';

type View = OverviewView & { prices: PriceRow[]; methods: MethodView[]; marginBps: number | null };

function Todo({ icon, title, text, href, button }: { icon: ReactNode; title: ReactNode; text: ReactNode; href: string; button: string }) {
  return <li className="line">{icon}<span className="grow"><b>{title}</b><br /><span className="muted small">{text}</span></span><Link className="btn line2 sm" href={href}>{button}</Link></li>;
}

export default async function Overview() {
  const v = await get<View>('overview');
  const a = v.attention;
  const broken = a.broken.filter(c => c !== 'BOOKS_OK' || !a.booksProblems); // the books have their own line
  const main = v.suppliers[0];
  const low = main && main.balanceCents !== null && main.balanceCents < main.minBalanceCents;
  const quiet = !a.newItems && !a.costChanges && !a.rate && !a.orders.length && !a.refunds.length && !a.changes && !a.broken.length && !a.booksProblems;
  return (
    <>
      <div className="top"><h1>نظرة عامة</h1></div>
      <div className="stats">
        <div><span className="muted small">سعر الدولار بالصك</span><b className="num">{v.rate.lastMicro === null ? '—' : <>{rate(v.rate.lastMicro)} د.ل</>}</b>
          <span className={`small ${v.rate.reason || v.rate.old ? 'bad' : 'muted'}`}>{v.rate.reason ? 'البيع واقف بسبب السعر' : v.rate.old ? `قديم، ${ago(v.rate.observedAt)}` : `آخر تحديث ${ago(v.rate.observedAt)}`}</span></div>
        <div><span className="muted small">رصيدك عند المورّد</span><b className="num" dir="ltr" style={{ textAlign: 'right' }}>{main?.balanceCents == null ? '—' : usd(main.balanceCents)}</b>
          <span className={`small ${low ? 'bad' : 'muted'}`}>{main?.minBalanceCents ? <>حد التنبيه <bdi dir="ltr">{usd(main.minBalanceCents)}</bdi></> : 'ما فيش حد تنبيه'}</span></div>
        <div><span className="muted small">مبيعات اليوم</span><b className="num"><Money minor={v.today.salesMinor} /></b><span className="muted small">{v.today.orders ? count(v.today.orders, 'طلب', 'طلبين', 'طلبات') : 'ولا طلب'}{v.today.capMinor ? `، من سقف ${lyd(v.today.capMinor)}` : ''}</span></div>
        <div><span className="muted small">آخر مزامنة</span><b className={main?.lastError ? 'bad' : ''}>{!main?.lastSyncAt ? '—' : main.lastError ? 'فشلت' : 'ناجحة'}</b><span className="muted small">{main ? `${cards(main.items)}، ${ago(main.lastSyncAt)}` : 'ما في مورّد'}</span></div>
      </div>
      <div className="cols">
        <div className="stack">
          <Panel title="هامش الربح"><Margin now={v.marginBps} prices={v.prices.slice(0, 5)} /></Panel>
          <Panel title="طرق الدفع" side={`${v.methods.filter(m => m.isEnabled).length} من ${v.methods.length} شغّالة`}><p className="muted small" style={{ marginBottom: 8 }}>اللي تشغّله هنا يطلع للزبون في صفحة الدفع.</p><Methods list={v.methods} /></Panel>
          <Panel title="آخر الطلبات" side={<Link className="link" href="/orders">كل الطلبات</Link>}><OrderLines rows={v.orders} /></Panel>
        </div>
        <div className="stack">
          <Panel title="يحتاج قرارك">
            {quiet ? <p className="muted">كل شي تمام، ما في شي يستنى فيك.</p> : (
              <ul className="lines">
                {broken.length === 1 && <Todo icon={<TriangleAlert size={22} />} title={launchItems[broken[0]!]?.[0] ?? broken[0]} text="كان تمام ووقف" href="/launch" button="افتحه" />}
                {broken.length > 1 && <Todo icon={<TriangleAlert size={22} />} title={`${count(broken.length, '', 'بندين', 'بنود')} من قائمة الإطلاق مش تمام`} text="المتجر مفتوح وفيه حاجات لازم تتصلّح" href="/launch" button="افتحها" />}
                {a.rate && <Todo icon={<Banknote size={22} />} title={<>سعر جديد: {rate(a.rate.rateMicro)}</>} text={a.rate.status === 'PAUSED' ? 'ارتفع واجد، والبيع واقف لين تقرّر' : 'هبط واجد، ومازلنا نبيعو بالقديم'} href="/prices" button="قرّر" />}
                {a.changes > 0 && <Todo icon={<CheckCheck size={22} />} title={a.changes === 1 ? 'تغيير يستنى في الموافقة' : `${count(a.changes, 'تغيير', 'تغييرين', 'تغييرات')} يستنوا في الموافقة`} text="لازم شخص ثاني غير اللي طلبه" href="/approvals" button="راجع" />}
                {a.orders.map(o => <Todo key={o.id} icon={<CircleHelp size={22} />} title={<>طلب <bdi dir="ltr">{o.number}</bdi></>} text={attention[o.reason] ?? o.reason} href={`/orders/${o.id}`} button="افتحه" />)}
                {a.refunds.map(r => <Todo key={r.id} icon={<Undo2 size={22} />} title={<>مرتجع <Money minor={r.amountMinor} /></>} text={<><bdi dir="ltr">{r.number}</bdi>، {r.approved ? 'موافق عليه، ويستنى الإرسال' : 'يستنى في الموافقة'}</>} href="/refunds" button={r.approved ? 'ابعثه' : 'راجعه'} />)}
                {a.newItems > 0 && <Todo icon={<PackagePlus size={22} />} title={a.newItems === 1 ? 'بطاقة جديدة من المورّد' : `${cards(a.newItems)} جديدة من المورّد`} text="مخفية لين تراجع المنطقة والصورة" href="/supplier" button="راجعها" />}
                {a.costChanges > 0 && <Todo icon={<Banknote size={22} />} title={a.costChanges === 1 ? 'تكلفة هبطت واجد' : `${count(a.costChanges, 'تكلفة', 'تكلفتين', 'تكاليف')} هبطوا واجد`} text="ممكن غلط من المورّد" href="/supplier" button="راجعها" />}
                {a.booksProblems > 0 && <Todo icon={<Scale size={22} />} title="الحسابات مش مطابقة" text={`${count(a.booksProblems, 'ملاحظة', 'ملاحظتين', 'ملاحظات')} في آخر مطابقة`} href="/launch#books" button="شوفها" />}
              </ul>
            )}
          </Panel>
          <Panel title="إيقاف سريع">
            <div className="lines">
              <div className="line"><span className="grow"><b>الدفع عبر Ezone Pay</b><br /><span className="muted small">يوقف الدفع الجديد فقط</span></span><Switch on={v.switches.ezone} path="switches" field="open" extra={{ target: 'ezone' }} label="الدفع عبر Ezone Pay" sure="وقّف الدفع" /></div>
              <div className="line"><span className="grow"><b>الشراء من المورّد</b><br /><span className="muted small">المخزون المحلي يستمر</span></span><Switch on={v.switches.supplier} path="switches" field="open" extra={{ target: 'supplier' }} label="الشراء من المورّد" sure="وقّف الشراء" /></div>
            </div>
            {v.switches.ezoneDown && <div style={{ marginTop: 14 }}><Note>Ezone ما يردّش توّا. الدفع موقوف بروحه، ويرجع أول ما يردّ.</Note></div>}
          </Panel>
          <Panel title={v.launch.launched ? 'المتجر مفتوح' : 'قبل الإطلاق'} side={`${v.launch.done} من ${v.launch.total}`}>
            <p className="line" style={{ marginBottom: 14 }}>{v.launch.launched ? <CircleCheck size={20} style={{ color: 'var(--gr)' }} /> : <Circle size={20} />}<span className="grow">{v.launch.launched ? 'الناس كلها تقدر تشري.' : 'المتجر مقفول. يشري بس أصحاب أرقام التجربة.'}</span></p>
            <Link className="btn line2 sm" href="/launch">افتح القائمة</Link>
          </Panel>
          <Panel title="المظهر الموسمي"><Look look={v.look} /></Panel>
        </div>
      </div>
    </>
  );
}
