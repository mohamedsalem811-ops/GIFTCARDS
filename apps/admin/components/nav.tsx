'use client';
import type { MeView } from '@leptis/contracts';
import { CheckCheck, History, LayoutDashboard, LogOut, Menu as MenuIcon, Package, Percent, ReceiptText, RefreshCw, Rocket, Settings, Undo2, UserCog, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { roles } from '@/lib/format';
import { Menu, ThemeButton, useAct } from './act';
import { Logo } from './ui';

const rank = { SUPPORT: 1, MANAGER: 2, OWNER: 3 };
const links = [
  ['/', LayoutDashboard, 'نظرة عامة', 2], ['/approvals', CheckCheck, 'الموافقات', 2], ['/orders', ReceiptText, 'الطلبات', 1], ['/products', Package, 'المنتجات', 2], ['/prices', Percent, 'الأسعار', 2],
  ['/supplier', RefreshCw, 'المورّد', 2], ['/refunds', Undo2, 'المرتجعات', 2], ['/customers', Users, 'الزبائن', 1], ['/settings', Settings, 'الإعدادات', 2], null,
  ['/launch', Rocket, 'الإطلاق', 2], ['/team', UserCog, 'الفريق', 3], ['/log', History, 'السجل', 2],
] as const;

export function Nav({ me }: { me: MeView }) {
  const path = usePathname();
  const { run } = useAct();
  const list = (
    <>
      <nav className="nav" aria-label="لوحة الإدارة">
        {links.map((l, i) => {
          if (!l) return rank[me.role] >= 2 && <hr key={i} />;
          const [href, Icon, text, least] = l;
          if (rank[me.role] < least) return null;
          const on = href === '/' ? path === '/' : path.startsWith(href);
          return <Link key={href} href={href} aria-current={on ? 'page' : undefined}><Icon size={20} aria-hidden="true" />{text}{href === '/approvals' && me.waiting > 0 && <span className="pill"><span className="sr">يستنوا فيك: </span>{me.waiting}</span>}</Link>;
        })}
      </nav>
      <div className="mine">
        <b>{me.name}</b><span className="muted small">{roles[me.role]}</span>
        <div className="row" style={{ marginInline: -10 }}><ThemeButton /><button type="button" className="icon" aria-label="اخرج" title="اخرج" onClick={() => run('logout', {}, () => location.assign('/login'))}><LogOut size={20} /></button></div>
      </div>
    </>
  );
  return (
    <>
      <aside className="side"><div><Logo />{list}</div></aside>
      <Menu head={<><Logo size={24} /><span className="row" style={{ gap: 0 }}>{me.waiting > 0 && <span className="pill">{me.waiting}</span>}<span className="icon"><MenuIcon size={22} /></span></span></>}>{list}</Menu>
    </>
  );
}
