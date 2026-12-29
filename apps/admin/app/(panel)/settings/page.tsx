import type { BooksView, LaunchView, MethodView, OverviewView } from '@leptis/contracts';
import type { Metadata } from 'next';
import { Look } from '@/components/overview';
import { Contacts, MethodOrder } from '@/components/settings';
import { Panel } from '@/components/ui';
import { get, me } from '@/lib/server';

export const metadata: Metadata = { title: 'الإعدادات' };
export default async function Settings() {
  const [v, l, who] = await Promise.all([get<OverviewView & { methods: MethodView[] }>('overview'), get<{ launch: LaunchView; books: BooksView | null }>('launch'), me()]);
  return (
    <>
      <div className="top"><h1>الإعدادات</h1></div>
      <div className="cols">
        <Panel title="ترتيب طرق الدفع" side="زي ما يشوفها الزبون"><MethodOrder list={v.methods} /></Panel>
        <div className="stack">
          <Panel title="المظهر الموسمي"><Look look={v.look} /></Panel>
          {who.role === 'OWNER' && <Panel title="أرقام مهمة"><Contacts testPhones={l.launch.testPhones} alertPhone={l.launch.alertPhone} /></Panel>}
        </div>
      </div>
    </>
  );
}
