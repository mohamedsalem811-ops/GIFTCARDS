import type { Metadata } from 'next';
import { Account } from '@/components/account';
import { Shell } from '@/components/shell';

export const metadata: Metadata = { title: 'حسابي', robots: { index: false } };

export default function Page() {
  return <Shell title="حسابي" tab={3}><div className="wrap page"><h1 className="title desk">حسابي</h1><Account /></div></Shell>;
}
