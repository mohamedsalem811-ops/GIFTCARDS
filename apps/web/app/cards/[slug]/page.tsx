import { ChevronDown, ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Buy } from '@/components/buy';
import { Shell } from '@/components/shell';
import { SupportLink } from '@/components/bits';
import { CardImg, Shelf, Steps } from '@/components/ui';
import { region } from '@/lib/format';
import { product, products } from '@/lib/server';
import { MapPin, Ticket, Zap } from 'lucide-react';

type Props = PageProps<'/cards/[slug]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await product((await params).slug);
  return p ? { title: `بطاقة ${p.name} ${region(p.region).name}`, description: p.aboutAr ?? undefined } : {};
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const [p, all] = await Promise.all([product(slug), products()]);
  if (!p) notFound();
  const place = region(p.region);
  const same = all.filter(x => x.brand === p.brand);
  const others = all.filter(x => x.category === p.category && x.brand !== p.brand).slice(0, 5);
  return (
    <Shell title={p.name} back="/cards">
      <div className="wrap page">
        <nav aria-label="مسار الصفحة" className="crumb desk"><Link href="/cards">كل البطاقات</Link><ChevronLeft size={15} /><span dir="ltr">{p.name}</span><ChevronLeft size={15} /><span>{place.name}</span></nav>
        <div className="pd">
          <section className="pd-hero" style={{ background: p.color ?? '#1D2846' }}>
            <div>
              <h1>بطاقة {p.name}<br /> {place.name}</h1>
              <ul>
                <li><MapPin size={20} />{place.account ? <span>تخدم مع حساب <b>{place.account}</b> بس</span> : 'تخدم مع حسابك من أي منطقة'}</li>
                <li><Zap size={20} />الكود يوصلك بعد تأكيد الدفع</li>
                <li><Ticket size={20} />محفوظة في «بطاقاتي»</li>
              </ul>
            </div>
            <span data-fly><CardImg k={p.imageKey} name={p.name} eager /></span>
          </section>
          <Buy p={p} same={same} />
          <div className="info">
            {p.aboutAr && <p className="about">{p.aboutAr}</p>}
            <details open><summary>طريقة الاستعمال<ChevronDown size={22} /></summary><Steps text={p.redeemAr} /></details>
            {p.termsAr && <details><summary>الشروط<ChevronDown size={22} /></summary><p>{p.termsAr}</p></details>}
            <details><summary>الكود ما خدمش؟<ChevronDown size={22} /></summary><p>افتح الطلب من «طلباتي» واضغط «الكود ما خدمش»، ونتابعوه مع المورّد. <SupportLink className="accent">تواصل معانا</SupportLink></p></details>
          </div>
        </div>
        {others.length > 0 && <section className="sec"><div className="sec-head"><h2>بطاقات زيها</h2><Link href={`/cards?c=${p.category}`}>الكل</Link></div><Shelf list={others} /></section>}
      </div>
    </Shell>
  );
}
