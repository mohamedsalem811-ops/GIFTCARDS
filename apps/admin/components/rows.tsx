import type { MethodView, OrderRowView } from '@leptis/contracts';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { orderStatus, when } from '@/lib/format';
import { Switch } from './act';
import { Money, Tag, Thumb } from './ui';

export function OrderLines({ rows }: { rows: OrderRowView[] }) {
  if (!rows.length) return <p className="empty">ما في ولا طلب.</p>;
  return (
    <div className="lines">
      {rows.map(o => (
        <Link key={o.id} href={`/orders/${o.id}`} className="line row-link order">
          <Thumb k={o.imageKey} />
          <span className="grow"><b><bdi dir="ltr">{o.title}</bdi></b>{o.cards > 1 && <span className="muted small"> و{o.cards - 1} معاها</span>}<br /><span className="muted small"><bdi dir="ltr">{o.number}</bdi>، {when(o.at)}</span></span>
          <Tag of={(o.status === 'COMPLETED' || o.status === 'EXPIRED') && o.refundMinor > 0 ? ['فيها مرتجع', 'off'] : o.attention && o.status !== 'NEEDS_REVIEW' ? ['تحتاج نظرة', 'no'] : orderStatus[o.status]} />
          <b><Money minor={o.totalMinor} /></b><ChevronLeft size={18} style={{ color: 'var(--m)' }} aria-hidden="true" />
        </Link>
      ))}
    </div>
  );
}

export function Methods({ list }: { list: MethodView[] }) {
  if (!list.length) return <p className="empty">ما في ولا طريقة. جيبها من Ezone من الإعدادات.</p>;
  return (
    <div className="methods">
      {list.map(m => (
        <div key={m.code}><span className="pay"><img src={`/pay/${m.logo}.webp`} alt="" /></span><span className="grow">{m.name}</span><Switch on={m.isEnabled} path={`methods/${m.code}`} label={m.name} /></div>
      ))}
    </div>
  );
}
