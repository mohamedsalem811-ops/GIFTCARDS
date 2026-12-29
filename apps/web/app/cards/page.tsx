import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Shell } from '@/components/shell';
import { Store } from '@/components/store';
import { products } from '@/lib/server';

export const metadata: Metadata = { title: 'كل البطاقات' };

export default async function Page() {
  return <Shell title="كل البطاقات" tab={1} link="/cards" search><div className="wrap page"><Suspense><Store all={await products()} /></Suspense></div></Shell>;
}
