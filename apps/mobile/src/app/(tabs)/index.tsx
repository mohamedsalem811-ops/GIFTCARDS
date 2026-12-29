import { Link, useRouter } from 'expo-router';
import { ChevronDown, Clapperboard, CreditCard, Gamepad2, Gift, LayoutGrid, type LucideIcon, MousePointerClick, Smartphone, Snowflake, TicketCheck, Waves, WifiOff } from 'lucide-react-native';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { Search } from '@/components/search';
import { Decor, Sea, SEA_H, Snow, SnowCap } from '@/components/season';
import { Btn, CardImg, Empty, IconBtn, Logo, Press, ThemeBtn, Tile, Txt, Wait } from '@/components/ui';
import { message } from '@/lib/api';
import { BROWSE, useScreen } from '@/lib/screen';
import { useShop } from '@/lib/shop';
import { EASE, useFlag, useT } from '@/theme';

const art = [['ff', 132, 14, -14, 8], ['gplay', 132, -30, 56, -9], ['ps', 146, 12, 112, -5]] as const;
const cats: [string, LucideIcon, string][] = [['', LayoutGrid, 'كل البطاقات'], ['games', Gamepad2, 'ألعاب'], ['apps', Smartphone, 'تطبيقات'], ['media', Clapperboard, 'أفلام وموسيقى']];
const steps: [LucideIcon, string, string][] = [
  [MousePointerClick, 'اختار البطاقة والقيمة', 'تأكد إن منطقة البطاقة هي نفس منطقة حسابك.'],
  [CreditCard, 'ادفع بالدينار', 'ببطاقتك المصرفية، محفظتك الإلكترونية، ولا من رصيدك.'],
  [TicketCheck, 'خود الكود', 'يظهر في حسابك مع طريقة الاستعمال، وتلقاه وقت ما تبي.'],
];
const faq = [
  ['كيف نعرف البطاقة تخدم على حسابي؟', 'كل بطاقة مكتوب عليها المنطقة. بطاقة أمريكا تخدم على حساب أمريكي بس، فتأكد من منطقة حسابك قبل الدفع.'],
  ['وين يوصلني الكود؟', 'في صفحة طلبك وفي قسم «بطاقاتي»، ومعاه خطوات الاستعمال.'],
  ['شن نقدر ندير لو الكود ما خدمش؟', 'افتح الطلب واضغط «الكود ما خدمش». نراجعوه مع المورّد ونردّوا عليك.'],
  ['كيف يتحسب السعر؟', 'السعر اللي تشوفه هو السعر النهائي بالدينار، ويقعد ثابت 10 دقائق لما تبدا الدفع.'],
] as const;

function Words({ sea }: { sea?: boolean }) {
  const { c } = useT();
  return (
    <View style={{ position: 'absolute', right: 20, top: sea ? 22 : 24, width: 176 }}>
      <Txt w="b" size={24} color={sea ? c.htx : c.oi} style={{ lineHeight: 34 }} accessibilityRole="header">بطاقتك المفضلة، وبالدينار الليبي</Txt>
      <Link href="/cards" asChild><Btn kind={sea ? 'hero' : 'ink'} text="تسوّق البطاقات" style={{ marginTop: 16, height: 46, alignSelf: 'flex-start' }} /></Link>
    </View>
  );
}

/** Draws a banner at its phone size and enlarges it as one piece, so the drawing keeps its proportions on a tablet. */
function Zoom({ k, width, height, children }: { k: number; width: number; height: number; children: ReactNode }) {
  if (k === 1) return <>{children}</>;
  // Grown from the top middle, so it lands the same way in right-to-left and left-to-right.
  return <View style={{ height: height * k, alignItems: 'center' }}><View style={{ width: width / k, transform: [{ scale: k }], transformOrigin: 'top' }}>{children}</View></View>;
}

function Hero({ snow }: { snow: boolean }) {
  const { c } = useT();
  const still = useReducedMotion();
  const [width, setWidth] = useState(0);
  return (
    <View onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      <View style={{ height: 212, borderRadius: 24, overflow: 'hidden', backgroundColor: c.o }}>
        <View style={{ position: 'absolute', left: 0, top: 0, width: 190, height: 212 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {art.map(([k, w, x, y, r], i) => (
            // The cards are dealt once, when the page opens.
            <Animated.View key={k} style={[{ position: 'absolute', left: x, top: y, transform: [{ rotate: `${r}deg` }], boxShadow: '0 18px 34px rgba(70,20,0,.38)', borderRadius: 11 },
              !still && { animationName: { from: { opacity: 0, transform: [{ translateY: 26 }, { rotate: `${r - 6}deg` }] } }, animationDuration: '550ms', animationDelay: `${120 + 70 * i}ms`, animationFillMode: 'backwards', animationTimingFunction: EASE }]}>
              <CardImg k={k} width={w} />
            </Animated.View>
          ))}
        </View>
        <Words />
      </View>
      {snow && <SnowCap width={width} />}
    </View>
  );
}

function Head({ title, more }: { title: string; more?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 30, marginBottom: 12 }}>
      <Txt w="b" size={21} accessibilityRole="header">{title}</Txt>
      {more && <Link href="/cards" asChild><Press accessibilityRole="link" style={{ paddingVertical: 8, paddingStart: 12 }}><Txt w="s" size={15} color="ol">{more}</Txt></Press></Link>}
    </View>
  );
}

export default function Home() {
  const { c } = useT();
  const router = useRouter();
  const top = useSafeAreaInsets().top;
  const screen = useScreen(true);
  const side = screen.side(BROWSE);
  const tiles = screen.grid(BROWSE, 168);
  const zoom = screen.wide ? Math.min(1.5, tiles.inner / 560) : 1;
  const { products, loadProducts, season } = useShop();
  const [on, setOn] = useFlag(`motion-${season}`);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [pulling, setPulling] = useState(false);
  const [open, setOpen] = useState(0);
  const load = useCallback(() => loadProducts().then(() => setError(''), e => setError(message(e))), [loadProducts]);
  useEffect(() => { void load(); }, [load]);
  const pull = async () => { setPulling(true); await load(); setPulling(false); };
  const search = () => { router.navigate({ pathname: '/cards', params: { q: q.trim() } }); setQ(''); };
  const store = (cat: string) => router.navigate({ pathname: '/cards', params: { c: cat } });
  // Whole rows only, whatever the width.
  const shown = tiles.n === 2 ? 8 : tiles.n * 2;
  const best = products?.slice(0, shown) ?? [], rest = products?.slice(shown, shown + 8) ?? [];
  const Motion = season === 'snow' ? Snowflake : Waves;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: top + 6, paddingHorizontal: side, paddingBottom: 36 }} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={pulling} onRefresh={pull} tintColor={c.o} colors={[c.o]} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 54 }}>
          <Logo />
          <View style={{ flexDirection: 'row', marginEnd: -10 }}>
            {season && <IconBtn icon={Motion} color={on ? 'ol' : 'm'} label={season === 'snow' ? (on ? 'وقّف الثلج' : 'رجّع الثلج') : on ? 'هدّي البحر' : 'حرّك البحر'} onPress={() => setOn(!on)} />}
            <ThemeBtn />
          </View>
        </View>
        <View style={{ marginTop: 6, marginBottom: 14 }}><Search value={q} onChange={setQ} onSubmit={search} /></View>
        <Zoom k={zoom} width={tiles.inner} height={season === 'sea' ? SEA_H : 212}>
          {season === 'sea' ? <Decor instead={<Hero snow={false} />}><Sea on={on}><Words sea /></Sea></Decor> : <Hero snow={season === 'snow'} />}
        </Zoom>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16, marginTop: 14 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
          {cats.map(([k, Icon, text]) => (
            <Press key={k} onPress={() => store(k)} accessibilityRole="link" style={{ height: 46, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 15, borderRadius: 13, borderWidth: 1, borderColor: c.l, backgroundColor: c.p }}>
              <Icon size={19} color={c.ol} /><Txt w="m">{text}</Txt>
            </Press>
          ))}
        </ScrollView>
        {products === null && (error ? <Empty icon={WifiOff} title="ما قدرناش نفتحو المتجر" text={error}><Btn text="جرّب مرة ثانية" onPress={load} /></Empty> : <Wait />)}
        {best.length > 0 && (
          <>
            <Head title="الأكثر طلباً" more="الكل" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 18, columnGap: tiles.gap }}>{best.map(p => <View key={p.id} style={{ width: tiles.w }}><Tile p={p} /></View>)}</View>
          </>
        )}
        {rest.length > 0 && (
          <>
            <Head title="ترفيه واشتراكات" more="الكل" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>{rest.map(p => <Tile key={p.id} p={p} wide={168} />)}</ScrollView>
          </>
        )}
        <View style={{ marginTop: 30, padding: 20, borderRadius: 24, backgroundColor: c.p2, overflow: 'hidden' }}>
          <Txt w="b" size={21} accessibilityRole="header">فرّح حد ببطاقة هدية</Txt>
          <Txt color="m" style={{ marginTop: 6, marginBottom: 16 }}>اختار بطاقة، واكتب رقمه ورسالة منك عند الدفع. يفتح الكود برقمه، والفاتورة تقعد عندك.</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <Link href="/cards" asChild><Btn icon={Gift} text="اختار الهدية" /></Link>
            <View style={{ width: 132, transform: [{ rotate: '-5deg' }], marginBottom: -4 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <CardImg k="apple" width={132} radius={10} />
              <Svg viewBox="0 0 320 202" width={132} height={83.5} style={{ position: 'absolute', top: 0, left: 0 }}>
                <Path d="M214 0h30v202h-30zM0 136h320v30H0z" fill="#FF6B35" />
                <G transform="translate(169 108)"><Path d="M60 42C38 4 8 8 12 30C15 46 42 46 60 42C78 46 105 46 108 30C112 8 82 4 60 42Z" fill="#FF6B35" stroke="#D94A17" strokeWidth="3" /><Circle cx="60" cy="41" r="11" fill="#D94A17" /></G>
              </Svg>
            </View>
          </View>
        </View>
        <Head title="تشري في ثلاث خطوات" />
        <View style={{ gap: 10, flexDirection: screen.wide ? 'row' : 'column' }}>
          {steps.map(([Icon, title, text], i) => (
            <View key={title} style={{ flex: screen.wide ? 1 : undefined, flexDirection: 'row', gap: 14, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: c.l, backgroundColor: c.p }}>
              <Icon size={28} color={c.ol} />
              <View style={{ flex: 1 }}><Txt w="s">{i + 1}. {title}</Txt><Txt color="m" size={15}>{text}</Txt></View>
            </View>
          ))}
        </View>
        <Head title="أسئلة متكررة" />
        <View style={{ borderRadius: 18, borderWidth: 1, borderColor: c.l, backgroundColor: c.p, paddingHorizontal: 16 }}>
          {faq.map(([ask, answer], i) => (
            <View key={ask} style={i ? { borderTopWidth: 1, borderTopColor: c.l } : null}>
              <Press shrink={1} accessibilityRole="button" accessibilityState={{ expanded: open === i }} onPress={() => setOpen(open === i ? -1 : i)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 15 }}>
                <Txt w="s" style={{ flex: 1 }}>{ask}</Txt><ChevronDown size={20} color={c.m} style={{ transform: [{ rotate: open === i ? '180deg' : '0deg' }] }} />
              </Press>
              {open === i && <Txt color="m" style={{ paddingBottom: 15 }}>{answer}</Txt>}
            </View>
          ))}
        </View>
        <Link href="/terms" asChild><Press accessibilityRole="link" style={{ padding: 16, marginTop: 8 }}><Txt w="m" color="m" center style={{ textDecorationLine: 'underline' }}>الشروط والاسترجاع</Txt></Press></Link>
        <Txt size={13} color="m" center>كل العلامات والشعارات ملك لأصحابها.</Txt>
      </ScrollView>
      {season === 'snow' && <Decor><Snow on={on} /></Decor>}
    </View>
  );
}
