import type { Metadata } from 'next';
import { Setup } from '@/components/door';
import { Logo } from '@/components/ui';

export const metadata: Metadata = { title: 'جهّز حسابك' };
export default function Page() {
  return <main className="door"><div><Logo size={36} /><div className="panel"><Setup /></div></div></main>;
}
