import type { BooksView, LaunchView } from '@leptis/contracts';
import type { Metadata } from 'next';
import { Rocket } from 'lucide-react';
import { Act } from '@/components/act';
import { Checklist } from '@/components/settings';
import { Note, Panel } from '@/components/ui';
import { ago, bookProblem, count } from '@/lib/format';
import { get, me } from '@/lib/server';

export const metadata: Metadata = { title: 'الإطلاق' };
export default async function Launch() {
  const [{ launch: v, books }, who] = await Promise.all([get<{ launch: LaunchView; books: BooksView | null }>('launch'), me()]);
  const left = v.items.filter(i => !i.ok).length;
  return (
    <>
      <div className="top"><h1>الإطلاق</h1><span className="muted num">{v.items.length - left} من {v.items.length}</span></div>
      <div className="cols">
        <div className="stack"><Checklist v={v} /></div>
        <div className="stack">
          <Panel title={v.launched ? 'المتجر مفتوح' : 'المتجر مقفول'}>
            {v.launched ? <p>الناس كلها تقدر تشري. البنود اللي يفحصها النظام تقعد تنفحص كل 5 دقائق.</p> : (
              <div className="stack" style={{ gap: 14 }}>
                <p>{left > 0 ? `مازال ${count(left, 'بند', 'بندين', 'بنود')}. الزر ينفتح لما يكمل كل شي.` : 'كل البنود تمام.'}</p>
                {who.role === 'OWNER' ? <Act path="launch/open" className="btn" disabled={left > 0} sure="المتجر ينفتح لكل الناس. متأكد؟"><Rocket size={19} />إطلاق المتجر</Act> : <Note>المالك بس يقدر يفتح المتجر.</Note>}
              </div>
            )}
          </Panel>
          <Panel title="مطابقة الحسابات" side={books ? ago(books.at) : undefined} id="books">
            <div className="stack" style={{ gap: 14 }}>
              <p className="muted">كل ليلة نقارنو الطلبات والدفتر وEzone مع بعض.</p>
              {books && (books.problems.length === 0 ? <p className="good" style={{ fontWeight: 500 }}>كل شي مطابق. {books.checked > 0 && `تأكدنا من ${count(books.checked, 'دفعة', 'دفعتين', 'دفعات')} عند Ezone.`}</p> : <ul className="lines">{books.problems.map((p, i) => <li key={i}><b>{bookProblem[p.code] ?? p.code}</b><br /><bdi dir="ltr" className="muted small">{p.about}</bdi></li>)}</ul>)}
              <Act path="books/run">طابق توّا</Act>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
