import type { Metadata } from 'next';
import { DeleteAccount } from '@/components/delete-account';
import { Shell } from '@/components/shell';

export const metadata: Metadata = { title: 'حذف الحساب', robots: { index: false } };

export default function Page() {
  return <Shell title="حذف الحساب" tab={3}><div className="wrap page"><h1 className="title desk">حذف الحساب</h1><DeleteAccount /></div></Shell>;
}
