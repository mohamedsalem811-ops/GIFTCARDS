import { Lock } from 'lucide-react';
import type { Metadata } from 'next';
import { ThemeButton } from '@/components/bits';
import { Logo } from '@/components/ui';
import { Verify } from '@/components/verify';

export const metadata: Metadata = { title: 'نتأكدو من الدفع', robots: { index: false } };

export default async function Page({ params }: PageProps<'/pay/[id]'>) {
  return (
    <>
      <header className="head"><div className="wrap row" style={{ height: 76 }}><Logo size={34} /><span className="push"><ThemeButton /></span><span className="row muted desk" style={{ gap: 8, fontSize: 15 }}><Lock size={18} />دفع آمن</span></div></header>
      <main><Verify id={(await params).id} /></main>
    </>
  );
}
