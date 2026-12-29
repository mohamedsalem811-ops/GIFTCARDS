import type { CustomerView, Page } from '@leptis/contracts';
import type { Metadata } from 'next';
import Form from 'next/form';
import { Act } from '@/components/act';
import { Money, Pages, Panel } from '@/components/ui';
import { when } from '@/lib/format';
import { get, me, query } from '@/lib/server';

export const metadata: Metadata = { title: 'الزبائن' };
export default async function Customers({ searchParams }: PageProps<'/customers'>) {
  const { values, text } = await query(searchParams, ['q', 'page']);
  const [v, who] = await Promise.all([get<Page<CustomerView>>(`customers?${text}`), me()]);
  const { page: _, ...keep } = values;
  return (
    <>
      <div className="top"><h1>الزبائن</h1><span className="muted num">{v.total}</span></div>
      <div className="find"><Form action="/customers"><input name="q" type="search" defaultValue={values.q} placeholder="الاسم ولا التليفون" aria-label="دوّر على زبون" /></Form></div>
      <Panel>
        {v.rows.length === 0 ? <p className="empty">ما لقينا حد.</p> : (
          <div className="scroll"><table className="rows"><thead><tr><th>الزبون</th><th>الطلبات</th><th>المجموع</th><th>رصيده</th><th className="hide">من</th><th /></tr></thead>
            <tbody>{v.rows.map(c => (
              <tr key={c.id}><td className="full"><b>{c.name ?? 'بلا اسم'}</b><br /><span className="muted small nw"><bdi dir="ltr">{c.phone ?? 'بلا حساب'}</bdi></span></td><td className="num" data-l="الطلبات">{c.orders}</td><td data-l="المجموع"><Money minor={c.spentMinor} /></td><td data-l="رصيده"><Money minor={c.balanceMinor} /></td><td className="muted small nw hide">{when(c.since)}</td>
                <td>{who.role !== 'SUPPORT' && <Act path={`customers/${c.id}/block`} body={{ blocked: !c.isBlocked }} className={`btn sm ${c.isBlocked ? 'line2' : 'red'}`} sure={c.isBlocked ? undefined : 'ما عادش يقدر يدخل ولا يشري. متأكد؟'}>{c.isBlocked ? 'فك الحظر' : 'حظر'}</Act>}</td></tr>
            ))}</tbody></table></div>
        )}
      </Panel>
      <Pages page={v.page} pages={v.pages} path="/customers" values={keep} />
    </>
  );
}
