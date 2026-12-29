import type { Metadata } from 'next';
import { Cart } from '@/components/cart';
import { Shell } from '@/components/shell';
import { Shelf } from '@/components/ui';
import { products } from '@/lib/server';

export const metadata: Metadata = { title: 'السلة', robots: { index: false } };

export default async function Page() {
  const more = (await products()).filter(p => p.fromMinor !== null).slice(4, 9);
  return (
    <Shell title="السلة" tab={2}>
      <div className="wrap page"><h1 className="title desk">سلتك</h1><Cart /><section className="sec desk"><div className="sec-head"><h2>زيد بطاقة ثانية</h2></div><Shelf list={more} /></section></div>
    </Shell>
  );
}
