import * as Battery from 'expo-battery';
import { useFocusEffect } from 'expo-router';
import { Component, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming, Easing } from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useT } from '@/theme';
import { CardImg, thud } from './ui';

/** A drawing is only decoration. If it fails, the shop must still open. */
export class Decor extends Component<{ children: ReactNode; instead?: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.warn(e); }
  render() { return this.state.failed ? (this.props.instead ?? null) : this.props.children; }
}

/** Asked defensively: not every phone answers. */
function useSaving(): boolean {
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let sub: { remove(): void } | undefined;
    if (Platform.OS === 'web') return;
    try {
      Battery.isLowPowerModeEnabledAsync().then(setSaving, () => {});
      sub = Battery.addLowPowerModeListener(e => setSaving(e.lowPowerMode));
    } catch { /* no answer means not saving */ }
    return () => sub?.remove();
  }, []);
  return saving;
}

/** Decoration moves only while the customer is looking at it, and never in power saving. */
export function useLive(on: boolean): boolean {
  const still = useReducedMotion();
  const saving = useSaving();
  const [front, setFront] = useState(true);
  const [awake, setAwake] = useState(AppState.currentState !== 'background');
  useFocusEffect(useCallback(() => { setFront(true); return () => setFront(false); }, []));
  useEffect(() => { const s = AppState.addEventListener('change', v => setAwake(v === 'active')); return () => s.remove(); }, []);
  return on && !still && !saving && front && awake;
}

const rand = (i: number, k: number) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

/** Falling snow over the home page. Each flake is one small view moved by the phone's own animation engine, so React does no work per frame. */
export function Snow({ on }: { on: boolean }) {
  const { c, dark } = useT();
  const { width, height } = useWindowDimensions();
  const live = useLive(on);
  const flakes = useMemo(() => Array.from({ length: 30 }, (_, i) => {
    const size = 3 + rand(i, 1) * 5, sway = 14 + rand(i, 2) * 26, time = 8 + rand(i, 3) * 8;
    return {
      size, left: rand(i, 4) * width, opacity: 0.55 + rand(i, 5) * 0.45, time: Math.round(time * 1000), delay: -Math.round(rand(i, 6) * time * 1000),
      fall: {
        '0%': { transform: [{ translateY: -12 }, { translateX: 0 }] }, '50%': { transform: [{ translateY: height / 2 }, { translateX: sway }] },
        '100%': { transform: [{ translateY: height + 12 }, { translateX: -sway / 2 }] },
      },
    };
  }), [width, height]);
  if (!live) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {flakes.map((f, i) => (
        <Animated.View key={i} style={{
          position: 'absolute', top: 0, left: f.left, width: f.size, height: f.size, borderRadius: f.size, opacity: f.opacity, backgroundColor: dark ? '#FFFFFF' : '#8FA5D6',
          animationName: f.fall, animationDuration: f.time, animationDelay: f.delay, animationTimingFunction: 'linear', animationIterationCount: 'infinite',
        }} />
      ))}
    </View>
  );
}

/** Snow resting on the top edge of the banner. */
export function SnowCap({ width }: { width: number }) {
  const { dark } = useT();
  if (!width) return null;
  // A soft top line that follows the banner's round corners, and uneven drips under it.
  const end = width - 10;
  let d = `M10 22 Q10 6 30 5 Q${width / 2} 1 ${end - 20} 5 Q${end} 6 ${end} 22`;
  for (let x = end, i = 0; x > 10; i++) { const w = Math.min(x - 10, 24 + rand(i, 7) * 34), h = 3 + rand(i, 8) * 8; d += ` q${-w / 2} ${h * 2} ${-w} 0`; x -= w; }
  return <Svg pointerEvents="none" width={width} height={40} style={{ position: 'absolute', top: -7, left: 0 }}><Path d={`${d} Z`} fill={dark ? '#F6F8FD' : '#FFFFFF'} /></Svg>;
}

const SEA = {
  day: { a: '#3CC0C4', b: '#1BA0B4', c: '#0F84A3', c2: '#0A6488', foam: 'rgba(255,255,255,.75)', glint: '#FFF6D8', drop: '#EAFBFF', orb: '#FFD877', halo: 'rgba(255,214,120,.2)' },
  night: { a: '#2F4F9E', b: '#223E85', c: '#182E68', c2: '#0F1F4A', foam: 'rgba(196,214,255,.55)', glint: '#FFF3CF', drop: '#C9D9FF', orb: '#FFF3CF', halo: 'rgba(255,243,207,.07)' },
};
const H = 286, LEVEL = H - 62;
export const SEA_H = H;

/** One band of water, drawn two screens wide and slid sideways for ever. */
function Water({ width, top, waves, tall, fill, foam, time, live, back }: { width: number; top: number; waves: number; tall: number; fill: string; foam: string; time: number; live: boolean; back?: boolean }) {
  const d = useMemo(() => {
    let line = '';
    for (let x = 0; x <= width * 2 + 8; x += 8) line += `${x ? 'L' : 'M'}${x} ${(tall + tall * Math.sin((x / width) * waves * 2 * Math.PI)).toFixed(1)}`;
    return line;
  }, [width, waves, tall]);
  const slide = useMemo(() => ({ from: { transform: [{ translateX: back ? -width : 0 }] }, to: { transform: [{ translateX: back ? 0 : -width }] } }), [width, back]);
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: top - tall, width: width * 2, height: H - top + tall, animationName: slide, animationDuration: `${time}s`, animationTimingFunction: 'linear', animationIterationCount: 'infinite', animationPlayState: live ? 'running' : 'paused' }}>
      <Svg width={width * 2} height={H - top + tall}>
        <Path d={`${d} V${H} H0 Z`} fill={fill} />
        <Path d={d} stroke={foam} strokeWidth={1.6} fill="none" />
      </Svg>
    </Animated.View>
  );
}

function Boat({ k, left, bottom, width, tilt, live, n, drop }: { k: string; left: number; bottom: number; width: number; tilt: number; live: boolean; n: number; drop: string }) {
  const dip = useSharedValue(0), splash = useSharedValue(1);
  const still = useReducedMotion();
  const sink = useAnimatedStyle(() => ({ transform: [{ translateY: dip.get() }] }));
  const spray = useAnimatedStyle(() => { const p = splash.get(); return { opacity: p < 1 ? 1 - p : 0, transform: [{ translateY: -46 * p + 60 * p * p }, { scale: 0.6 + p * 0.5 }] }; });
  const press = () => {
    thud();
    if (still) return;
    // The card goes under, then the spring brings it back up past its line and settles.
    dip.set(withSequence(withTiming(20, { duration: 140, easing: Easing.out(Easing.quad) }), withSpring(0, { duration: 900, dampingRatio: 0.35 })));
    splash.set(0);
    splash.set(withTiming(1, { duration: 620, easing: Easing.linear }));
  };
  const bob = useMemo(() => ({
    '0%': { transform: [{ translateY: 0 }, { rotate: `${tilt}deg` }] }, '50%': { transform: [{ translateY: -5 }, { rotate: `${tilt + (n % 2 ? 2.2 : -2.2)}deg` }] }, '100%': { transform: [{ translateY: 0 }, { rotate: `${tilt}deg` }] },
  }), [tilt, n]);
  return (
    <Animated.View style={[{ position: 'absolute', left, bottom, width }, sink]}>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, bottom: 8, flexDirection: 'row', justifyContent: 'space-between' }, spray]}>
        {[5, 3, 4, 6, 3, 5].map((r, i) => <View key={i} style={{ width: r, height: r, borderRadius: r, backgroundColor: drop, marginTop: (i * 7) % 12 }} />)}
      </Animated.View>
      <Animated.View style={{ transform: [{ rotate: `${tilt}deg` }], animationName: bob, animationDuration: `${3.4 + n * 0.7}s`, animationTimingFunction: 'ease-in-out', animationIterationCount: 'infinite', animationPlayState: live ? 'running' : 'paused' }}>
        <Pressable onPress={press} accessibilityRole="button" accessibilityLabel="غطّس البطاقة"><CardImg k={k} width={width} radius={10} /></Pressable>
      </Animated.View>
    </Animated.View>
  );
}

/** Summer banner: a sea inside the banner with cards floating on it. Sun by day, moon and stars at night. */
export function Sea({ on, children }: { on: boolean; children: ReactNode }) {
  const { c, dark } = useT();
  const [width, setWidth] = useState(0);
  const live = useLive(on);
  const C = dark ? SEA.night : SEA.day;
  const sun = dark ? { x: 92, y: 50, r: 22 } : { x: 92, y: LEVEL - 82, r: 66 };
  const twinkle = { '0%': { opacity: 0.25 }, '50%': { opacity: 0.9 }, '100%': { opacity: 0.25 } };
  return (
    <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ height: H, borderRadius: 24, overflow: 'hidden', backgroundColor: c.sky[0] }}>
      {width > 0 && (
        <>
          <Svg pointerEvents="none" width={width} height={H} style={StyleSheet.absoluteFill}>
            <Defs><LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={c.sky[0]} /><Stop offset="0.78" stopColor={c.sky[1]} /></LinearGradient></Defs>
            <Rect width={width} height={H} fill="url(#sky)" />
            <Circle cx={sun.x} cy={sun.y} r={sun.r * (dark ? 2.5 : 1.62)} fill={C.halo} /><Circle cx={sun.x} cy={sun.y} r={sun.r * (dark ? 1.7 : 1.3)} fill={C.halo} />
            <Circle cx={sun.x} cy={sun.y} r={sun.r} fill={C.orb} />
            {dark && [[-0.35, -0.2, 0.2], [0.25, 0.3, 0.26], [0.3, -0.42, 0.13]].map(([x, y, r], i) => <Circle key={i} cx={sun.x + x! * sun.r} cy={sun.y + y! * sun.r} r={r! * sun.r} fill="rgba(206,190,146,.42)" />)}
          </Svg>
          {dark && Array.from({ length: 16 }, (_, i) => (
            <Animated.View key={i} pointerEvents="none" style={{
              position: 'absolute', left: rand(i, 1) * (width - 215), top: 8 + rand(i, 2) * 150, width: 2.4, height: 2.4, borderRadius: 2, backgroundColor: '#FFFFFF', opacity: 0.6,
              animationName: twinkle, animationDuration: `${3 + rand(i, 3) * 4}s`, animationDelay: `${-rand(i, 4) * 4}s`, animationIterationCount: 'infinite', animationPlayState: live ? 'running' : 'paused',
            }} />
          ))}
          <Water width={width} top={LEVEL - 14} waves={2} tall={3} fill={C.a} foam={C.foam} time={13} live={live} back />
          <Water width={width} top={LEVEL} waves={3} tall={4} fill={C.b} foam={C.foam} time={9} live={live} />
          <Boat k="gplay" left={118} bottom={50} width={106} tilt={11} live={live} n={1} drop={C.drop} />
          <Boat k="ps" left={14} bottom={36} width={138} tilt={-5} live={live} n={0} drop={C.drop} />
          <Water width={width} top={LEVEL + 16} waves={2} tall={5} fill={C.c} foam={C.foam} time={7} live={live} />
          <Svg pointerEvents="none" width={width} height={40} style={{ position: 'absolute', left: 0, bottom: 0 }}>
            <Defs><LinearGradient id="deep" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={C.c2} stopOpacity="0" /><Stop offset="1" stopColor={C.c2} /></LinearGradient></Defs>
            <Rect width={width} height={40} fill="url(#deep)" />
            {[0.18, 0.3, 0.12, 0.26, 0.2].map((x, i) => <Ellipse key={i} cx={sun.x * 0.5 + x * width} cy={10 + i * 6} rx={9 + (i % 3) * 5} ry={1.2} fill={C.glint} opacity={0.5} />)}
          </Svg>
        </>
      )}
      {children}
    </View>
  );
}
