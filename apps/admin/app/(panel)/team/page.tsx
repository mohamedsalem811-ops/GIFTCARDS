import type { StaffView } from '@leptis/contracts';
import type { Metadata } from 'next';
import { Team } from '@/components/settings';
import { Note } from '@/components/ui';
import { get, me } from '@/lib/server';

export const metadata: Metadata = { title: 'الفريق' };
export default async function Page() {
  const [list, who] = await Promise.all([get<StaffView[]>('staff'), me()]);
  const deciders = list.filter(p => p.isActive && p.isReady && p.role !== 'SUPPORT').length;
  return <><div className="top"><h1>الفريق</h1></div><div className="stack">{deciders < 2 && <Note>توّا في شخص واحد بس يقدر يوافق. ضيف شخص ثاني باش تقدروا تغيّروا الأسعار وترجّعوا الفلوس.</Note>}<Team list={list} me={who.id} /></div></>;
}
