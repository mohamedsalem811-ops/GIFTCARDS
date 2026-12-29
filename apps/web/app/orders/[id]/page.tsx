import type { Metadata } from 'next';
import { Order } from '@/components/order';
import { Shell } from '@/components/shell';

export const metadata: Metadata = { title: 'الطلب', robots: { index: false } };

export default async function Page({ params }: PageProps<'/orders/[id]'>) {
  return <Shell title="الطلب" back="/account" tab={3}><div className="wrap page"><Order id={(await params).id} /></div></Shell>;
}
