import { Lock } from 'lucide-react';
import type { Metadata } from 'next';
import { ThemeButton } from '@/components/bits';
import { Logo } from '@/components/ui';
import { ToApp } from '@/components/to-app';
import { Verify } from '@/components/verify';

export const metadata: Metadata = { title: 'نتأكدو من الدفع', robots: { index: false } };

export default async function Page({ params, searchParams }: PageProps<'/pay/[id]'>) {
  const [{ id }, { app }] = await Promise.all([params, searchParams]);
  // The address comes back from the payment page, so only a real payment id may reach the link to the app.
  const inApp = app === '1' && /^[0-9a-f-]{36}$/.test(id);
  return (
    <>
      <header className="head"><div className="wrap row" style={{ height: 76 }}><Logo size={34} /><span className="push"><ThemeButton /></span><span className="row muted desk" style={{ gap: 8, fontSize: 15 }}><Lock size={18} />دفع آمن</span></div></header>
      <main>{inApp ? <ToApp id={id} /> : <Verify id={id} />}</main>
    </>
  );
}
