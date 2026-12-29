import type { ReactNode } from 'react';
import { Nav } from '@/components/nav';
import { me } from '@/lib/server';

export default async function Layout({ children }: { children: ReactNode }) {
  return <div className="frame"><Nav me={await me()} /><main className="main">{children}</main></div>;
}
