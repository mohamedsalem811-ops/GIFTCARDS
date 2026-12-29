import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { cubicBezier } from 'react-native-reanimated';

/** The same colours as the website, see apps/web/app/base.css. */
const light = {
  bg: '#F5F7FB', p: '#FFFFFF', p2: '#E3E9F5', l: '#D9DFEB', t: '#10172A', m: '#556079', ol: '#B23A0C', tl: '#E8ECF5', sel: '#FFEFE8',
  gr: '#0B7549', inv: '#10172A', invt: '#FFFFFF', ib: '#8590A8', in: '#FFFFFF', o: '#FF6B35', oi: '#1A0A03',
  sky: ['#FF6B35', '#FF8A4A'] as [string, string], htx: '#1A0A03', hb: '#1A0A03', hbt: '#FFFFFF', veil: 'rgba(16,23,42,.55)',
};
const dark: typeof light = {
  bg: '#0B1122', p: '#141D35', p2: '#1D2846', l: '#2B385C', t: '#F6F8FD', m: '#AAB6D2', ol: '#FF9D75', tl: '#141D35', sel: '#33231F',
  gr: '#7FDDB0', inv: '#F6F8FD', invt: '#10172A', ib: '#6B7AA3', in: '#141D35', o: '#FF6B35', oi: '#1A0A03',
  sky: ['#0D1A40', '#1D3478'], htx: '#FFFFFF', hb: '#FF6B35', hbt: '#1A0A03', veil: 'rgba(0,0,0,.65)',
};
export type Colors = typeof light;
export type ColorName = { [K in keyof Colors]: Colors[K] extends string ? K : never }[keyof Colors];

export const font = { r: 'IBMPlexSansArabic_400Regular', m: 'IBMPlexSansArabic_500Medium', s: 'IBMPlexSansArabic_600SemiBold', b: 'IBMPlexSansArabic_700Bold' } as const;
/** Strong ease-out for things that arrive, and ease-in-out for things that move across the screen. */
export const EASE = cubicBezier(0.23, 1, 0.32, 1);
export const BOTH = cubicBezier(0.77, 0, 0.175, 1);

interface Theme { c: Colors; dark: boolean; flip(): void }
const Ctx = createContext<Theme>({ c: light, dark: false, flip: () => {} });
export const useT = (): Theme => useContext(Ctx);

/** Follows the phone until the customer picks light or dark, then remembers the pick. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [pick, setPick] = useState<'light' | 'dark' | null>(null);
  useEffect(() => { AsyncStorage.getItem('theme').then(v => { if (v === 'light' || v === 'dark') setPick(v); }, () => {}); }, []);
  const isDark = (pick ?? system) === 'dark';
  const flip = useCallback(() => {
    const next = isDark ? 'light' : 'dark';
    setPick(next);
    AsyncStorage.setItem('theme', next).catch(() => {});
  }, [isDark]);
  const value = useMemo(() => ({ c: isDark ? dark : light, dark: isDark, flip }), [isDark, flip]);
  return <Ctx value={value}>{children}</Ctx>;
}

/** Yes/no choice kept on the phone, on until the customer turns it off. */
export function useFlag(key: string): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(true);
  useEffect(() => { AsyncStorage.getItem(key).then(v => setOn(v !== 'off'), () => {}); }, [key]);
  return [on, next => { setOn(next); AsyncStorage.setItem(key, next ? 'on' : 'off').catch(() => {}); }];
}
