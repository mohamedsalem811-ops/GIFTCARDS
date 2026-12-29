import { ArrowLeft, ChevronDown, Clapperboard, CreditCard, Gamepad2, Gift, LayoutGrid, MousePointerClick, Smartphone, TicketCheck } from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { Sea, Snow } from '@/components/season';
import { Shell } from '@/components/shell';
import { CardImg, Shelf, Tile } from '@/components/ui';
import { season } from '@/lib/format';
import { products } from '@/lib/server';

const vars = (v: Record<string, string>) => v as CSSProperties;
const art = [
  ['nintendo', 252, 16, -50, -8], ['ff', 262, 226, 8, 8, '14px', '-14px'], ['gplay', 250, -6, 154, -9, '-30px', '56px'], ['pubg', 274, 206, 190, 7], ['ps', 318, 92, 76, -5, '12px', '112px'],
] as const;
const boats = [['ff', 240, 14, 82, -13], ['gplay', 230, 392, 80, 11, '118px', '50px', '106px'], ['ps', 316, 152, 56, -5, '14px', '36px', '138px']] as const;
const promos = [
  ['للي يلعب', 'شدّات وجواهر', 'تسوّق الألعاب', '/cards?c=games', 'pubg', 'ff'],
  ['لتليفونك', 'تطبيقات واشتراكات', 'تسوّق التطبيقات', '/cards?c=apps', 'apple', 'gplay'],
  ['للكونسول', 'ألعاب وإضافات', 'تسوّق الكونسول', '/cards?c=games', 'ps', 'xbox'],
] as const;
const faq = [
  ['كيف نعرف البطاقة تخدم على حسابي؟', 'كل بطاقة مكتوب عليها المنطقة. بطاقة أمريكا تخدم على حساب أمريكي بس، فتأكد من منطقة حسابك قبل الدفع.'],
  ['وين يوصلني الكود؟', 'في صفحة طلبك وفي قسم «بطاقاتي»، ومعاه خطوات الاستعمال.'],
  ['شن نقدر ندير لو الكود ما خدمش؟', 'افتح الطلب واضغط «الكود ما خدمش». نراجعوه مع المورّد ونردّوا عليك.'],
  ['كيف يتحسب السعر؟', 'السعر اللي تشوفه هو السعر النهائي بالدينار، ويقعد ثابت 10 دقائق لما تبدا الدفع.'],
] as const;

export default async function Home() {
  const all = await products();
  const now = season();
  const top = all.slice(0, 8);
  const rest = all.slice(8, 13);
  const words = (
    <div className="hero-text">
      <h1>بطاقتك المفضلة،<br /> وبالدينار الليبي</h1>
      <p>اختار البطاقة، ادفع ببطاقتك المصرفية، والكود يوصلك أول ما يتأكد الدفع.</p>
      <div className="row"><Link href="/cards" className="btn ink">تسوّق البطاقات</Link><Link href="#how" className="btn white">كيف نشري؟</Link></div>
    </div>
  );
  return (
    <>
      {now === 'snow' && <Snow />}
      <Shell tab={0} link="/" season={now}>
        <div className="wrap" style={{ paddingBottom: 48 }}>
          <div className="hero-gap">
            {now === 'sea' ? (
              <Sea boats={boats.map(([k, w, x, y, r, px, pb, pw]) => (
                <span key={k} className={`boat ${px ? '' : 'extra'}`} data-tilt={r}
                  style={{ left: `${(x / 11.2).toFixed(2)}%`, bottom: y, width: `${(w / 11.2).toFixed(2)}%`, transform: `rotate(${r}deg)`, ...vars({ '--px': px ?? '0', '--pb': pb ?? '0', '--pw': pw ?? '0' }) }}>
                  <CardImg k={k} eager />
                </span>
              ))}>{words}</Sea>
            ) : (
              <div className="hero" data-hero>
                <svg aria-hidden="true" viewBox="0 0 100 100"><path d="M50 10V90M10 50H90" stroke="#F65A22" strokeWidth="27" strokeLinecap="round" /></svg>
                {words}
                <div className="hero-art" aria-hidden="true">
                  {art.map(([k, w, x, y, r, px, py], i) => (
                    <CardImg key={k} k={k} eager className={px ? '' : 'extra'}
                      style={{ width: w, left: x, top: y, transform: `rotate(${r}deg)`, animationDelay: `${120 + 70 * i}ms`, ...vars({ '--px': px ?? '0', '--py': py ?? '0' }) }} />
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="promos">
            {promos.map(([a, b, button, href, front, behind]) => (
              <Link key={a} href={href} className="promo press"><strong>{a}<br />{b}</strong><span className="btn inv">{button}</span><CardImg k={behind} className="lift" /><CardImg k={front} className="lift" /></Link>
            ))}
          </div>
          <nav aria-label="تصفّح حسب القسم" className="cats">
            <Link href="/cards" className="press"><LayoutGrid size={24} />كل البطاقات</Link>
            <Link href="/cards?c=games" className="press"><Gamepad2 size={24} />ألعاب</Link>
            <Link href="/cards?c=apps" className="press"><Smartphone size={24} />تطبيقات</Link>
            <Link href="/cards?c=media" className="press"><Clapperboard size={24} />أفلام وموسيقى</Link>
            <Link href="#gift" className="press"><Gift size={24} />هدايا</Link>
          </nav>
          <section className="sec">
            <div className="sec-head"><h2>الأكثر طلباً</h2><Link href="/cards">كل البطاقات<ArrowLeft size={18} /></Link></div>
            <div className="tiles">{top.map(p => <Tile key={p.id} p={p} />)}</div>
          </section>
          {rest.length > 0 && (
            <section className="sec">
              <div className="sec-head"><h2>ترفيه واشتراكات</h2><Link href="/cards">الكل<ArrowLeft size={18} /></Link></div>
              <Shelf list={rest} />
            </section>
          )}
          <section className="sec gift" id="gift">
            <div className="gift-text">
              <h2>فرّح حد ببطاقة هدية</h2>
              <p>اختار بطاقة، واكتب رقمه ورسالة منك عند الدفع. يفتح الكود برقمه، والفاتورة تقعد عندك.</p>
              <Link href="/cards" className="btn"><Gift size={20} />اختار الهدية</Link>
            </div>
            <div className="gift-art" aria-hidden="true"><div>
              <CardImg k="apple" className="lift" style={{ borderRadius: 18 }} />
              <svg viewBox="0 0 320 202" style={{ position: 'absolute', inset: 0, width: '100%' }}>
                <path d="M214 0h30v202h-30zM0 136h320v30H0z" fill="#FF6B35" />
                <g transform="translate(169 108)"><path d="M60 42C38 4 8 8 12 30C15 46 42 46 60 42C78 46 105 46 108 30C112 8 82 4 60 42Z" fill="#FF6B35" stroke="#D94A17" strokeWidth="3" /><circle cx="60" cy="41" r="11" fill="#D94A17" /></g>
              </svg>
            </div></div>
          </section>
          <section className="sec" id="how">
            <div className="sec-head"><h2>تشري في ثلاث خطوات</h2></div>
            <ol className="steps plain">
              <li><span className="between"><MousePointerClick size={30} /><span className="n">1</span></span><b>اختار البطاقة والقيمة</b><span className="muted">تأكد إن منطقة البطاقة هي نفس منطقة حسابك.</span></li>
              <li><span className="between"><CreditCard size={30} /><span className="n">2</span></span><b>ادفع بالدينار</b><span className="muted">ببطاقتك المصرفية، محفظتك الإلكترونية، ولا من رصيدك.</span></li>
              <li><span className="between"><TicketCheck size={30} /><span className="n">3</span></span><b>خود الكود</b><span className="muted">يظهر في حسابك مع طريقة الاستعمال، وتلقاه وقت ما تبي.</span></li>
            </ol>
          </section>
          <section className="sec">
            <div className="sec-head"><h2>أسئلة متكررة</h2></div>
            <div className="faq">{faq.map(([q, a], i) => <details key={q} open={i === 0}><summary>{q}<ChevronDown size={20} /></summary><p>{a}</p></details>)}</div>
          </section>
        </div>
      </Shell>
    </>
  );
}
