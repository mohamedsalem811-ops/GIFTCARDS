import type { ProductView } from '@leptis/contracts';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { Link, useRouter } from 'expo-router';
import { ArrowRight, Globe, type LucideIcon, Minus, Moon, Plus, Sun } from 'lucide-react-native';
import { type ReactNode, useEffect, useState } from 'react';
import { Modal, Platform, Pressable, type PressableProps, type StyleProp, Text, type TextProps, type TextStyle, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedProps, useReducedMotion, useSharedValue, withDelay, withTiming, Easing } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { site } from '@/lib/api';
import { cardPath, lyd, region } from '@/lib/format';
import { COLUMN, useScreen } from '@/lib/screen';
import { type ColorName, EASE, font, useT } from '@/theme';

/** In the browser build used for testing, Latin names would otherwise sit on the left. Android already aligns them with the Arabic. */
const web = Platform.OS === 'web';

/** All text in the app. Arabic letters need the tall line, or their marks are cut. */
export function Txt({ w = 'r', size = 16, color = 't', center, ltr, style, ...rest }: TextProps & {
  w?: keyof typeof font; size?: number; color?: ColorName | (string & {}); center?: boolean; ltr?: boolean; style?: StyleProp<TextStyle>;
}) {
  const { c } = useT();
  const tone = (c as unknown as Record<string, string>)[color] ?? color;
  return <Text {...rest} style={[{ fontFamily: font[w], fontSize: size, lineHeight: Math.round(size * 1.6), color: tone }, web && { textAlign: 'right' }, center && { textAlign: 'center' }, ltr && { writingDirection: 'ltr' }, style]} />;
}

export const tap = () => { void Haptics.selectionAsync().catch(() => {}); };
export const thud = () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); };
export const cheer = () => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); };

/** Anything the finger presses: it answers on the way down, and acts on the way up. */
export function Press({ style, children, disabled, shrink = 0.97, ...rest }: Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle>; children?: ReactNode; shrink?: number }) {
  const [down, setDown] = useState(false);
  return (
    <Pressable {...rest} disabled={disabled} onPressIn={() => setDown(true)} onPressOut={() => setDown(false)} pressRetentionOffset={16} accessibilityState={{ disabled: Boolean(disabled), ...rest.accessibilityState }}>
      <Animated.View style={[{ transitionProperty: 'transform', transitionDuration: '120ms', transitionTimingFunction: EASE, transform: [{ scale: down && !disabled ? shrink : 1 }] }, style, disabled && { opacity: 0.5 }]}>{children}</Animated.View>
    </Pressable>
  );
}

type Kind = 'main' | 'line' | 'inv' | 'ink' | 'white' | 'hero';
export function Btn({ text, icon: Icon, kind = 'main', big, onPress, disabled, style, label }: {
  text?: string; icon?: LucideIcon; kind?: Kind; big?: boolean; onPress?: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>; label?: string;
}) {
  const { c } = useT();
  const [bg, fg, border] = { main: [c.o, c.oi, c.o], line: ['transparent', c.t, c.l], inv: [c.inv, c.invt, c.inv], ink: ['#1A0A03', '#FFFFFF', '#1A0A03'], white: ['#FFFFFF', '#1A0A03', '#FFFFFF'], hero: [c.hb, c.hbt, c.hb] }[kind] as [string, string, string];
  return (
    <Press onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label ?? text}
      style={[{ height: big ? 58 : 48, paddingHorizontal: big ? 22 : 20, borderRadius: big ? 16 : 14, borderWidth: 1, borderColor: border, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 }, style]}>
      {Icon && <Icon size={big ? 22 : 20} color={fg} />}
      {text !== undefined && <Txt w={big ? 'b' : 's'} size={big ? 18 : 16} color={fg} numberOfLines={1}>{text}</Txt>}
    </Press>
  );
}

export function IconBtn({ icon: Icon, label, onPress, color = 't', size = 23 }: { icon: LucideIcon; label: string; onPress?: () => void; color?: ColorName; size?: number }) {
  const { c } = useT();
  return <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={label} shrink={0.9} style={{ width: 46, height: 46, alignItems: 'center', justifyContent: 'center' }}><Icon size={size} color={c[color]} /></Press>;
}

export function ThemeBtn() {
  const { dark, flip } = useT();
  return <IconBtn icon={dark ? Sun : Moon} label="بدّل بين الداكن والفاتح" onPress={flip} />;
}

/** Top bar of every page that is not a tab. */
export function Bar({ title, back }: { title: string; back?: () => void }) {
  const { c } = useT();
  const router = useRouter();
  const top = useSafeAreaInsets().top;
  const leave = back ?? (() => (router.canGoBack() ? router.back() : router.replace('/')));
  const side = useScreen().side(COLUMN);
  return (
    <View style={{ paddingTop: top, backgroundColor: c.bg }}>
      <View style={{ height: 58, flexDirection: 'row', alignItems: 'center', paddingHorizontal: side - 10 }}>
        <IconBtn icon={ArrowRight} label="رجوع" onPress={leave} />
        <Txt w="s" size={19} numberOfLines={1} style={{ flex: 1, marginHorizontal: 4 }} accessibilityRole="header">{title}</Txt>
        <ThemeBtn />
      </View>
    </View>
  );
}

export function Mark({ size }: { size: number }) {
  const { c } = useT();
  const turn = 'rotate(-7 22 23)';
  return (
    <Svg viewBox="0 0 48 40" width={Math.round(size * 1.2)} height={size}>
      <Rect x="9" y="5" width="34" height="23" rx="5" fill={c.inv} transform="rotate(12 26 16)" />
      <Rect x="4" y="11" width="36" height="25" rx="5.5" fill="#FF6B35" transform={turn} />
      <Path d="M10 16.6H34" stroke="#1A0A03" strokeWidth="3" strokeLinecap="round" transform={turn} />
      <Path d="M16 36V27.5A6 6 0 0 1 28 27.5V36Z" fill="#1A0A03" transform={turn} />
    </Svg>
  );
}
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="ليبتس كارد" style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: Math.round(size * 0.28) }}>
      <Mark size={size} /><Txt w="b" size={Math.round(size * 0.74)}>Leptis Card</Txt>
    </View>
  );
}

const SHAPE = 800 / 506;
export function CardImg({ k, name = '', width, radius = 11, style }: { k: string | null; name?: string; width: number | `${number}%`; radius?: number; style?: StyleProp<ViewStyle> }) {
  const { c } = useT();
  return (
    <View style={[{ width, aspectRatio: SHAPE, borderRadius: radius, backgroundColor: c.p2, overflow: 'hidden' }, style]}>
      <Image source={{ uri: site(cardPath(k)) }} style={{ flex: 1 }} contentFit="cover" transition={150} accessibilityLabel={name ? `بطاقة ${name}` : undefined} accessible={Boolean(name)} />
    </View>
  );
}

export function Where({ code, size = 16, color = 'm', text = 14 }: { code: string; size?: number; color?: ColorName; text?: number }) {
  const { c } = useT();
  const r = region(code);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {r.flag ? <Image source={{ uri: site(`/flags/${r.flag}.svg`) }} style={{ width: size, height: size, borderRadius: size / 2 }} /> : <Globe size={size} color={c[color]} />}
      <Txt size={text} color={color} w="m">{r.name}</Txt>
    </View>
  );
}

const from = (p: ProductView) => (p.fromMinor === null ? 'مش متوفرة توّا' : `من ${lyd(p.fromMinor)} د.ل`);
export function Tile({ p, wide }: { p: ProductView; wide?: number }) {
  const { c } = useT();
  return (
    <Link href={`/card/${p.slug}`} asChild>
      <Press style={wide ? { width: wide } : { flex: 1 }} accessibilityRole="link" accessibilityLabel={`بطاقة ${p.name} ${region(p.region).name}، ${from(p)}`}>
        <View style={{ height: wide ? 118 : 158, borderRadius: 20, borderWidth: 1, borderColor: c.l, backgroundColor: c.tl, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 18 }}>
          {!wide && <View style={{ position: 'absolute', top: 9, start: 10 }}><Where code={p.region} size={15} text={13} /></View>}
          <CardImg k={p.imageKey} width={wide ? 122 : 128} radius={9} style={{ transform: [{ rotate: '-6deg' }] }} />
        </View>
        <Txt w="s" size={wide ? 15 : 16} numberOfLines={1} style={{ marginTop: 8, paddingHorizontal: 4 }}>{p.name}</Txt>
        <Txt size={wide ? 13 : 14} color="m" style={{ paddingHorizontal: 4 }}>{from(p)}</Txt>
      </Press>
    </Link>
  );
}

const ADraw = Animated.createAnimatedComponent(Path);
const ARing = Animated.createAnimatedComponent(Circle);
/** The green tick draws itself once, when the server has confirmed. */
export function Tick({ size }: { size: number }) {
  const { c } = useT();
  const still = useReducedMotion();
  const ring = useSharedValue(still ? 0 : 126), mark = useSharedValue(still ? 0 : 28);
  useEffect(() => {
    if (still) return;
    ring.set(withDelay(100, withTiming(0, { duration: 500, easing: Easing.bezier(0.77, 0, 0.175, 1) })));
    mark.set(withDelay(500, withTiming(0, { duration: 300, easing: Easing.bezier(0.23, 1, 0.32, 1) })));
  }, [still, ring, mark]);
  const a = useAnimatedProps(() => ({ strokeDashoffset: ring.get() }));
  const b = useAnimatedProps(() => ({ strokeDashoffset: mark.get() }));
  return (
    <Svg viewBox="0 0 48 48" width={size} height={size} fill="none" stroke={c.gr} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round">
      <ARing cx="24" cy="24" r="20" strokeDasharray="126" animatedProps={a} />
      <ADraw d="M15 25l6.5 6.5L34 18.5" strokeDasharray="28" animatedProps={b} />
    </Svg>
  );
}

export function Note({ icon: Icon, children, alert, style }: { icon: LucideIcon; children: ReactNode; alert?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c } = useT();
  return (
    <View accessibilityRole={alert ? 'alert' : undefined} accessibilityLiveRegion={alert ? 'assertive' : undefined}
      style={[{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: alert ? c.ol : c.l, backgroundColor: alert ? c.sel : c.p }, style]}>
      <Icon size={21} color={alert ? c.ol : c.m} style={{ marginTop: 2 }} />
      <Txt size={15} style={{ flex: 1 }}>{children}</Txt>
    </View>
  );
}

export function Qty({ value, set, min = 1 }: { value: number; set: (n: number) => void; min?: number }) {
  const { c } = useT();
  const side = (Icon: LucideIcon, label: string, off: boolean, n: number) => (
    <Press accessibilityRole="button" accessibilityLabel={label} disabled={off} shrink={0.88} onPress={() => { tap(); set(n); }} style={{ width: 46, height: 46, alignItems: 'center', justifyContent: 'center' }}><Icon size={20} color={c.t} /></Press>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: c.l, borderRadius: 13, backgroundColor: c.bg }}>
      {side(Plus, 'زيد وحدة', value >= 10, value + 1)}
      <Txt w="b" center style={{ minWidth: 24 }} accessibilityLiveRegion="polite">{value}</Txt>
      {side(Minus, 'نقّص وحدة', value <= min, value - 1)}
    </View>
  );
}

export function Steps({ text }: { text: string | null }) {
  if (!text) return <Txt color="m">الخطوات تلقاها مكتوبة على البطاقة.</Txt>;
  return <View style={{ gap: 6 }}>{text.split('\n').map((s, i) => <View key={s} style={{ flexDirection: 'row', gap: 8 }}><Txt w="s" color="ol">{i + 1}.</Txt><Txt style={{ flex: 1 }}>{s}</Txt></View>)}</View>;
}

export function Empty({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text?: string; children?: ReactNode }) {
  const { c } = useT();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 56, paddingHorizontal: 24, gap: 8 }}>
      <Icon size={40} color={c.m} />
      <Txt w="s" size={18} center>{title}</Txt>
      {text && <Txt color="m" center>{text}</Txt>}
      {children && <View style={{ marginTop: 12 }}>{children}</View>}
    </View>
  );
}
export const Wait = () => <Txt color="m" center style={{ paddingVertical: 60 }} accessibilityLiveRegion="polite">لحظة…</Txt>;

export function Sum({ label, minor, size = 20 }: { label: string; minor: number | null; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Txt w="b" size={size}>{label}</Txt>
      <Txt w="b" size={size} accessibilityLiveRegion="polite">{minor === null ? '—' : `${lyd(minor)} د.ل`}</Txt>
    </View>
  );
}

/** Covers the screen while the payment page is being prepared. */
export function Opening({ on }: { on: boolean }) {
  const { c } = useT();
  const still = useReducedMotion();
  return (
    <Modal visible={on} transparent animationType="fade" statusBarTranslucent onRequestClose={() => {}}>
      <View style={{ flex: 1, backgroundColor: c.veil, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <View accessibilityViewIsModal accessibilityLiveRegion="polite" style={{ width: '100%', maxWidth: 360, padding: 28, borderRadius: 24, backgroundColor: c.p, alignItems: 'center' }}>
          <View style={{ width: 92, height: 92, alignItems: 'center', justifyContent: 'center', marginBottom: 18 }}>
            <Animated.View style={[{ position: 'absolute', top: 0, left: 0 }, !still && { animationName: { from: { transform: [{ rotate: '0deg' }] }, to: { transform: [{ rotate: '360deg' }] } }, animationDuration: '1s', animationTimingFunction: 'linear', animationIterationCount: 'infinite' }]}>
              <Svg viewBox="0 0 92 92" width={92} height={92} fill="none" strokeWidth={4} strokeLinecap="round"><Circle cx="46" cy="46" r="43" stroke={c.l} /><Path d="M46 3a43 43 0 0 1 43 43" stroke="#FF6B35" /></Svg>
            </Animated.View>
            <Mark size={40} />
          </View>
          <Txt w="b" size={21} center>نفتحو في صفحة الدفع</Txt>
          <Txt color="m" center style={{ marginTop: 4 }}>اختار طريقتك غادي وكمّل الدفع، وبعدها ارجع للتطبيق.</Txt>
        </View>
      </View>
    </Modal>
  );
}
