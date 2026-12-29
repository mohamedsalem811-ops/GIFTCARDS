import type { OrderRowView, Page } from '@leptis/contracts';
import type { Metadata } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import { OrderLines } from '@/components/rows';
import { Pages, Panel } from '@/components/ui';
import { get, query } from '@/lib/server';

export const metadata: Metadata = { title: 'الطلبات' };
const filters = [['', 'الكل'], ['ATTENTION', 'يستنوا فيك'], ['PROCESSING', 'قيد التنفيذ'], ['COMPLETED', 'وصلت'], ['UNPAID', 'ما اندفعتش']] as const;

export default async function Orders({ searchParams }: PageProps<'/orders'>) {
  const { values, text } = await query(searchParams, ['q', 'filter', 'page']);
  const v = await get<Page<OrderRowView>>(`orders?${text}`);
  const { page: _, ...keep } = values;
  return (
    <>
      <div className="top"><h1>الطلبات</h1><span className="muted num">{v.total}</span></div>
      <div className="find">
        <Form action="/orders">{values.filter && <input type="hidden" name="filter" value={values.filter} />}<input name="q" type="search" defaultValue={values.q} placeholder="رقم الطلب، الاسم ولا التليفون" aria-label="دوّر في الطلبات" /></Form>
        <div className="picks">{filters.map(([code, name]) => <Link key={code} className="pick" aria-current={(values.filter ?? '') === code ? 'true' : undefined} href={`/orders?${new URLSearchParams({ ...(values.q ? { q: values.q } : {}), ...(code ? { filter: code } : {}) })}`}>{name}</Link>)}</div>
      </div>
      <Panel><OrderLines rows={v.rows} /></Panel>
      <Pages page={v.page} pages={v.pages} path="/orders" values={keep} />
    </>
  );
}
