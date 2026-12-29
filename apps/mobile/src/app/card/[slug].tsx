import type { ProductDetail } from '@leptis/contracts';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronDown, CircleCheck, SearchX, ShoppingCart, WifiOff } from 'lucide-react-native';
import { type ComponentRef, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bar, Btn, CardImg, Empty, Press, Qty, Steps, tap, thud, Tile, Txt, Wait, Where } from '@/components/ui';
import { api, ApiFail, message, supportUrl } from '@/lib/api';
import { face, lyd, region } from '@/lib/format';
import { useShop } from '@/lib/shop';
import { COLUMN, useScreen } from '@/lib/screen';
import { EASE, useT } from '@/theme';

function Fold({ title, open: first, children }: { title: string; open?: boolean; children: ReactNode }) {
  const { c } = useT();
  const [open, setOpen] = useState(Boolean(first));
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: c.l }}>
      <Press shrink={1} accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 16 }}>
        <Txt w="s" size={18}>{title}</Txt><ChevronDown size={22} color={c.m} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Press>
      {open && <View style={{ paddingBottom: 16 }}>{children}</View>}
    </View>
  );
}

export default function Card() {
  const { c } = useT();
  const router = useRouter();
  const bottom = useSafeAreaInsets().bottom;
  const { side: sideOf, wide } = useScreen();
  const side = sideOf(COLUMN);
  const still = useReducedMotion();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { products, loadProducts, cart, count, setItem } = useShop();
  const [p, setP] = useState<ProductDetail | null>(null);
  const [problem, setProblem] = useState<'' | 'none' | 'net'>('');
  const [id, setId] = useState<string>();
  const [q, setQ] = useState(1);
  const [state, setState] = useState<{ added?: boolean; busy?: boolean; error?: string }>({});

  const load = useCallback(async () => {
    setProblem('');
    try {
      // Always the price of this moment, because the customer decides here.
      const d = await api<ProductDetail>('GET', `/products/${encodeURIComponent(slug)}`);
      const fixed = d.variants.filter(v => v.minFaceMinor === v.maxFaceMinor);
      setP(d);
      setId(now => (fixed.some(v => v.id === now) ? now : (fixed.find((v, i) => i > 0 && v.priceMinor !== null) ?? fixed.find(v => v.priceMinor !== null) ?? fixed[0])?.id));
    } catch (e) { setProblem(e instanceof ApiFail && e.status === 404 ? 'none' : 'net'); }
  }, [slug]);
  useEffect(() => { setP(null); setQ(1); setState({}); void load(); }, [load]);
  useEffect(() => { if (!products) loadProducts().catch(() => {}); }, [products, loadProducts]);

  // A copy of the card flies from the picture to the cart button.
  const picture = useRef<ComponentRef<typeof View>>(null), target = useRef<ComponentRef<typeof View>>(null), page = useRef<ComponentRef<typeof View>>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; w: number } | null>(null);
  const fx = useSharedValue(0), fy = useSharedValue(0), ft = useSharedValue(0);
  const flying = useAnimatedStyle(() => {
    const t = ft.get();
    return { opacity: t < 0.85 ? 1 : 1 - (t - 0.85) / 0.3, transform: [{ translateX: fx.get() * t }, { translateY: fy.get() * t - 70 * Math.sin(t * Math.PI) }, { rotate: `${-6 + 12 * t}deg` }, { scale: 1 - 0.88 * t }] };
  });
  const fly = () => {
    if (still) return;
    page.current?.measureInWindow((px, py) => picture.current?.measureInWindow((ax, ay, aw, ah) => target.current?.measureInWindow((bx, by, bw, bh) => {
      setGhost({ x: ax - px, y: ay - py, w: aw });
      fx.set(bx + bw / 2 - ax - aw / 2); fy.set(by + bh / 2 - ay - ah / 2); ft.set(0);
      ft.set(withTiming(1, { duration: 480, easing: Easing.bezier(0.77, 0, 0.175, 1) }));
      setTimeout(() => setGhost(null), 500);
    })));
  };

  if (!p) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Bar title="البطاقة" />
        {problem === 'none' ? <Empty icon={SearchX} title="البطاقة هذي مش موجودة"><Link href="/cards" asChild><Btn text="كل البطاقات" /></Link></Empty>
          : problem === 'net' ? <Empty icon={WifiOff} title="ما قدرناش نفتحو البطاقة" text={message(new ApiFail(0, 'OFFLINE'))}><Btn text="جرّب مرة ثانية" onPress={load} /></Empty> : <Wait />}
      </View>
    );
  }
  const place = region(p.region);
  const values = p.variants.filter(v => v.minFaceMinor === v.maxFaceMinor);
  const v = values.find(x => x.id === id);
  const price = v?.priceMinor ?? null;
  const same = (products ?? []).filter(x => x.brand === p.brand);
  const others = (products ?? []).filter(x => x.category === p.category && x.brand !== p.brand).slice(0, 5);
  const add = async () => {
    if (!v) return;
    setState({ busy: true });
    fly();
    try {
      const has = cart?.items.find(i => i.variantId === v.id && i.faceMinor === v.minFaceMinor)?.quantity ?? 0;
      await setItem(v.id, v.minFaceMinor, Math.min(10, has + q));
      thud();
      setState({ added: true });
    } catch (e) { setState({ error: message(e) }); }
  };
  return (
    <View ref={page} style={{ flex: 1, backgroundColor: c.bg }}>
      <Bar title={p.name} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: side, paddingBottom: 28 }}>
        <View style={{ padding: 20, paddingTop: 26, borderRadius: 24, backgroundColor: p.color ?? '#1D2846', gap: 22 }}>
          <View ref={picture} collapsable={false} style={{ alignSelf: 'center', transform: [{ rotate: '-6deg' }], borderRadius: 13, borderWidth: 1, borderColor: 'rgba(255,255,255,.28)', boxShadow: '0 22px 44px rgba(0,8,30,.55)' }}>
            <CardImg k={p.imageKey} name={p.name} width={wide ? 270 : 206} radius={13} />
          </View>
          <View>
            <Txt w="b" size={25} color="#FFFFFF" style={{ lineHeight: 34 }} accessibilityRole="header">بطاقة {p.name} {place.name}</Txt>
            <Txt color="#FFFFFF" style={{ marginTop: 4 }}>{place.account ? <>تخدم مع حساب <Txt w="b" color="#FFFFFF">{place.account}</Txt> بس</> : 'تخدم مع حسابك من أي منطقة'}</Txt>
          </View>
        </View>
        {same.length > 1 && (
          <>
            <Txt w="s" size={18} style={{ marginTop: 22, marginBottom: 10 }} accessibilityRole="header">من أي منطقة حسابك؟</Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
              {same.map(x => (
                <Press key={x.id} accessibilityRole="button" accessibilityState={{ selected: x.id === p.id }} onPress={() => { if (x.id !== p.id) { tap(); router.setParams({ slug: x.slug }); } }}
                  style={{ height: 50, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 13, borderWidth: x.id === p.id ? 2 : 1, borderColor: x.id === p.id ? c.o : c.l, backgroundColor: x.id === p.id ? c.sel : c.p }}>
                  <Where code={x.region} size={20} color="t" text={16} />
                </Press>
              ))}
            </ScrollView>
          </>
        )}
        <Txt w="s" size={18} style={{ marginTop: 22, marginBottom: 10 }} accessibilityRole="header">اختار القيمة</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {values.map(x => (
            <View key={x.id} style={{ width: '31%', flexGrow: 1, maxWidth: '32.2%' }}>
              <Press accessibilityRole="button" accessibilityState={{ selected: x.id === id }} disabled={x.priceMinor === null} onPress={() => { tap(); setId(x.id); setState({}); }}
                style={{ minHeight: 66, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 2, borderColor: x.id === id ? c.o : c.l, backgroundColor: x.id === id ? c.sel : c.bg }}>
                <Txt w="b" size={18} style={{ lineHeight: 25 }}>{face(x.minFaceMinor, x.currency)}</Txt>
                <Txt size={13} color="m" style={{ lineHeight: 19 }}>{x.priceMinor === null ? 'كمّلت' : `${lyd(x.priceMinor)} د.ل`}</Txt>
              </Press>
            </View>
          ))}
        </View>
        {p.aboutAr && <Txt color="m" style={{ marginTop: 20 }}>{p.aboutAr}</Txt>}
        <View style={{ marginTop: 20, borderBottomWidth: 1, borderBottomColor: c.l }}>
          <Fold title="طريقة الاستعمال" open><Steps text={p.redeemAr} /></Fold>
          {p.termsAr && <Fold title="الشروط"><Txt color="m">{p.termsAr}</Txt></Fold>}
          <Fold title="الكود ما خدمش؟">
            <Txt color="m">افتح الطلب من «طلباتي» واضغط «الكود ما خدمش»، ونتابعوه مع المورّد.</Txt>
            {supportUrl && <Press accessibilityRole="link" onPress={() => { void Linking.openURL(supportUrl!); }} style={{ paddingVertical: 8 }}><Txt w="s" color="ol">تواصل معانا</Txt></Press>}
          </Fold>
        </View>
        {others.length > 0 && (
          <>
            <Txt w="b" size={21} style={{ marginTop: 26, marginBottom: 12 }} accessibilityRole="header">بطاقات زيها</Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>{others.map(x => <Tile key={x.id} p={x} wide={168} />)}</ScrollView>
          </>
        )}
      </ScrollView>
      <View style={{ paddingHorizontal: side, paddingTop: 12, paddingBottom: bottom + 12, gap: 10, backgroundColor: c.p, borderTopWidth: 1, borderTopColor: c.l }}>
        {state.added && (
          <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <CircleCheck size={21} color={c.gr} /><Txt style={{ flex: 1 }}>زدناها. في السلة {count}</Txt>
            <Link href="/cart" asChild><Press accessibilityRole="link" style={{ padding: 6 }}><Txt w="s" color="ol">شوف السلة</Txt></Press></Link>
          </View>
        )}
        {state.error ? <Txt color="ol" accessibilityRole="alert">{state.error}</Txt> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Txt size={14} color="m" style={{ lineHeight: 18 }}>تدفع</Txt>
            {price === null ? <Txt w="b" size={26}>—</Txt> : (
              // The new total rolls up into place each time the value or the count changes.
              <Animated.View key={`${id}${q}`} style={still ? null : { animationName: { from: { opacity: 0, transform: [{ translateY: 8 }] } }, animationDuration: '180ms', animationTimingFunction: EASE }}>
                <Txt w="b" size={26} style={{ lineHeight: 36 }} accessibilityLiveRegion="polite">{lyd(price * q)} <Txt w="m" size={16}>د.ل</Txt></Txt>
              </Animated.View>
            )}
          </View>
          <Qty value={q} set={n => { setQ(n); setState({}); }} />
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Btn big text={price === null ? 'مش متوفرة توّا' : 'اشري الآن'} disabled={price === null} onPress={() => router.push({ pathname: '/checkout', params: { card: p.slug, v: String(v!.id), q: String(q) } })} /></View>
          <View ref={target} collapsable={false}><Btn big kind="line" icon={ShoppingCart} label="زيدها للسلة" disabled={price === null || state.busy} onPress={add} style={{ width: 62, paddingHorizontal: 0 }} /></View>
        </View>
      </View>
      {ghost && <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: ghost.x, top: ghost.y }, flying]}><CardImg k={p.imageKey} width={ghost.w} radius={13} /></Animated.View>}
    </View>
  );
}
