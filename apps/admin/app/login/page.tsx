import type { Metadata } from 'next';
import { Login } from '@/components/door';
import { Logo } from '@/components/ui';

export const metadata: Metadata = { title: 'الدخول' };
export default function Page() {
  return <main className="door"><div><Logo size={36} /><div className="panel"><Login /></div></div></main>;
}
