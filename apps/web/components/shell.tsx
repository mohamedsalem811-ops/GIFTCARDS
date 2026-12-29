import { ArrowRight, CreditCard, Headset, LayoutGrid, ShoppingCart, Store, Tag, UserRound, Zap } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Season } from '@/lib/format';
import { BodyClass, CartCount, MotionButton, Search, SupportLink, ThemeButton } from './bits';
import { Logo } from './ui';

const links: [string, string][] = [['/', 'المتجر'], ['/cards', 'كل البطاقات'], ['/cards?c=games', 'ألعاب'], ['/cards?c=apps', 'تطبيقات'], ['/cards?c=media', 'أفلام وموسيقى'], ['/#how', 'كيف نشري؟']];
const tabs = [['/', 'المتجر', Store], ['/cards', 'الأقسام', LayoutGrid], ['/cart', 'السلة', ShoppingCart], ['/account', 'حسابي', UserRound]] as const;

/** Page frame. `title` gives phones a back bar instead of the logo. `tab` is the lit phone tab, none hides the tabs. */
export function Shell({ children, title, back = '/', tab, link, season = null, search }: {
  children: ReactNode; title?: string; back?: string; tab?: 0 | 1 | 2 | 3; link?: string; season?: Season; search?: boolean;
}) {
  return (
    <>
      <BodyClass name={`${title ? '' : 'home '}${tab === undefined ? '' : 'tabbed'}`} />
      <a href="#main" className="sr">اذهب للمحتوى</a>
      <div className="strip desk"><div className="wrap">
        <span><Zap size={16} />الكود يوصلك بعد تأكيد الدفع</span><span><Tag size={16} />السعر النهائي بالدينار</span>
        <span><CreditCard size={16} />ادفع ببطاقتك ولا محفظتك</span><span><Headset size={16} />مساعدة من صفحة طلبك</span>
      </div></div>
      <header className="head desk"><div className="wrap">
        <div className="head-top">
          <Logo /><Search />
          <div className="row" style={{ gap: 0 }}>
            <MotionButton season={season} /><ThemeButton />
            <Link href="/account" aria-label="حسابي" className="icon"><UserRound size={22} /></Link>
            <Link href="/cart" aria-label="السلة" className="icon" data-cart><ShoppingCart size={22} /><CartCount /></Link>
          </div>
        </div>
        <nav aria-label="الأقسام الرئيسية" className="links">
          {links.map(([href, text]) => <Link key={href} href={href} aria-current={href === link ? 'page' : undefined}>{text}</Link>)}
        </nav>
      </div></header>
      {title ? (
        <header className="bar phone"><Link href={back} aria-label="رجوع" className="icon"><ArrowRight size={23} /></Link><b>{title}</b><ThemeButton /></header>
      ) : (
        <header className="top phone">
          <div className="between" style={{ width: '100%' }}><Logo size={32} /><div className="row" style={{ gap: 0 }}><MotionButton season={season} /><ThemeButton /></div></div>
          <Search />
        </header>
      )}
      {title && search && <div className="phone wrap"><Search /></div>}
      <main id="main">{children}</main>
      <footer className="foot"><div className="wrap">
        <div className="foot-cols">
          <div><Logo size={34} /><p className="muted" style={{ marginTop: 14, fontSize: 15, maxWidth: 240 }}>بطاقات الألعاب والتطبيقات، بالدينار الليبي.</p></div>
          <div><b>المتجر</b><Link href="/cards">كل البطاقات</Link><Link href="/cards?c=games">ألعاب</Link><Link href="/cards?c=apps">تطبيقات</Link><Link href="/cards?c=media">أفلام وموسيقى</Link></div>
          <div><b>حسابك</b><Link href="/account">طلباتي</Link><Link href="/account#cards">بطاقاتي</Link><Link href="/account#balance">رصيدي</Link></div>
          <div><b>المساعدة</b><Link href="/#how">كيف نشري؟</Link><Link href="/terms">الشروط والاسترجاع</Link><SupportLink>تواصل معانا</SupportLink></div>
        </div>
        <p className="foot-end">كل العلامات والشعارات ملك لأصحابها.</p>
      </div></footer>
      {tab !== undefined && (
        <nav aria-label="التنقل" className="tabbar phone">
          {tabs.map(([href, text, Icon], i) => (
            <Link key={href} href={href} aria-current={i === tab ? 'page' : undefined}><Icon size={22} />{text}{i === 2 && <CartCount />}</Link>
          ))}
        </nav>
      )}
    </>
  );
}
