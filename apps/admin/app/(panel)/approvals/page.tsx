import type { ChangeView } from '@leptis/contracts';
import type { Metadata } from 'next';
import { ArrowLeft } from 'lucide-react';
import { Act } from '@/components/act';
import { Note, Panel, Prices, Tag } from '@/components/ui';
import { changeLines, kindNames } from '@/lib/change';
import { when } from '@/lib/format';
import { get } from '@/lib/server';

export const metadata: Metadata = { title: 'الموافقات' };

const Lines = ({ c }: { c: ChangeView }) => (
  <div className="diff num">
    {changeLines(c.before, c.after).map(l => (
      <span key={l.name} style={{ display: 'contents' }}><span className="muted">{l.name}</span><span>{l.old !== null && l.now !== null ? <s>{l.old}</s> : l.old}</span>{l.old !== null && l.now !== null ? <ArrowLeft size={15} aria-label="يولّي" style={{ alignSelf: 'center' }} /> : <span />}<b>{l.now}</b></span>
    ))}
  </div>
);

export default async function Approvals() {
  const all = await get<ChangeView[]>('changes');
  const open = all.filter(c => c.status === 'PENDING');
  const done = all.filter(c => c.status !== 'PENDING');
  return (
    <>
      <div className="top"><h1>الموافقات</h1></div>
      <div className="stack">
        <Note>الهامش والعمولات والحدود، وأي فلوس تتحرك، يطلبها شخص ويوافق عليها شخص ثاني.</Note>
        {open.length === 0 && <Panel><p className="empty">ما في شي يستنى في الموافقة.</p></Panel>}
        {open.map(c => (
          <Panel key={c.id} title={<>{kindNames[c.kind]}{c.about && <>: <bdi dir="ltr">{c.about}</bdi></>}</>} side={`${c.by}، ${when(c.at)}`}>
            <Lines c={c} />
            {c.note && <p style={{ marginTop: 12 }}><span className="muted">السبب: </span>{c.note}</p>}
            {c.prices && <details className="more" open={!c.mine} style={{ marginTop: 10 }}><summary>الأثر على الأسعار</summary><Prices rows={c.prices.before} now={c.prices.after} /></details>}
            <div className="wrapline" style={{ marginTop: 16, alignItems: 'flex-start' }}>
              {c.mine ? <><Act path={`changes/${c.id}/decide`} body={{ approve: false }}>اسحب الطلب</Act><span className="muted small" style={{ alignSelf: 'center' }}>الطلب منك، فلازم يوافق عليه شخص ثاني.</span></>
                : <><Act path={`changes/${c.id}/decide`} body={{ approve: true }} className="btn">وافق</Act><Act path={`changes/${c.id}/decide`} body={{ approve: false }}>ارفض</Act></>}
            </div>
          </Panel>
        ))}
        {done.length > 0 && (
          <Panel title="اللي فات">
            <div className="lines">
              {done.map(c => (
                <div key={c.id} className="line past" style={{ alignItems: 'flex-start' }}>
                  <span className="grow"><b>{kindNames[c.kind]}{c.about && <>: <bdi dir="ltr">{c.about}</bdi></>}</b><Lines c={c} /></span>
                  <span className="small muted" style={{ textAlign: 'end' }}><Tag of={c.status === 'APPROVED' ? ['تمّت', 'ok'] : ['مرفوض', 'off']} /><br />الطلب: {c.by}، القرار: {c.decidedBy}<br />{when(c.decidedAt!)}</span>
                </div>
              ))}
            </div>
          </Panel>
        )}
      </div>
    </>
  );
}
