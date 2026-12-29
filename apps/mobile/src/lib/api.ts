import type { ApiError } from '@leptis/contracts';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** The website's address. The app reaches the store's API and pictures through it. */
const SITE = (process.env.EXPO_PUBLIC_SITE_URL ?? '').replace(/\/+$/, '');
export const site = (path: string): string => `${SITE}${path}`;
export const supportUrl: string | null = process.env.EXPO_PUBLIC_SUPPORT_URL || null;

export class ApiFail extends Error {
  constructor(readonly status: number, readonly code: string, readonly details?: unknown) {
    super(code);
  }
}

/** The session token lives in the phone's encrypted store. The browser build exists only for testing. */
const KEY = 'lc_session';
const web = Platform.OS === 'web';
let token: Promise<string | null> | null = null;
const read = (): Promise<string | null> => (token ??= (web ? Promise.resolve(globalThis.localStorage?.getItem(KEY) ?? null) : SecureStore.getItemAsync(KEY)).catch(() => null));
export async function keepToken(value: string | null): Promise<void> {
  token = Promise.resolve(value);
  try {
    if (web) { if (value) localStorage.setItem(KEY, value); else localStorage.removeItem(KEY); }
    else if (value) await SecureStore.setItemAsync(KEY, value); else await SecureStore.deleteItemAsync(KEY);
  } catch { /* the session then lasts until the app closes */ }
}

export async function api<T = void>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const session = await read();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 25_000);
  let res: Response, text: string;
  try {
    res = await fetch(site(`/api/v1${path}`), {
      method, signal: stop.signal, body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        'x-leptis-app': Platform.OS === 'ios' ? 'ios' : 'android', ...(session ? { authorization: `Bearer ${session}` } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers,
      },
    });
    text = await res.text();
  } catch {
    throw new ApiFail(0, 'OFFLINE');
  } finally {
    clearTimeout(timer);
  }
  let data: unknown;
  try { data = text ? JSON.parse(text) : undefined; } catch { throw new ApiFail(res.status, 'SERVER'); }
  if (!res.ok) {
    const { error } = (data ?? {}) as Partial<ApiError>;
    throw new ApiFail(res.status, error?.code ?? 'SERVER', error?.details);
  }
  return data as T;
}

const texts: Record<string, string> = {
  OFFLINE: 'ما قدرناش نوصلو للمتجر. تأكد من الإنترنت وجرّب مرة ثانية.',
  PAYMENT_UNAVAILABLE: 'صفحة الدفع واقفة توّا. طلبك محفوظ، جرّب بعد شوية.',
  PAYMENT_BUSY: 'مازلنا نجهزو في صفحة الدفع. جرّب بعد ثواني.',
  ITEM_UNAVAILABLE: 'البطاقة هذي كمّلت توّا. اختار قيمة ثانية ولا بطاقة ثانية.',
  SALES_PAUSED: 'البيع واقف شوية لين يتحدّث السعر. جرّب بعد شوية.',
  NOT_OPEN_YET: 'المتجر مازال ما فتحش. قريب إن شاء الله.',
  STORE_CAP: 'وقفنا البيع اليوم. جرّب غدوة.',
  DAILY_LIMIT: 'وصلت للحد اليومي للشراء. جرّب غدوة.',
  TOO_MANY_OPEN_ORDERS: 'عندك طلبات واجدة ما كمّلتش دفعها. كمّلها من «طلباتي» ولا استنى 10 دقائق.',
  ALREADY_PAID: 'الطلب هذا مدفوع. تلقاه في «طلباتي».',
  ORDER_IN_REVIEW: 'دفعتك نراجعو فيها توّا. ما تدفعش مرة ثانية.',
  LOW_BALANCE: 'رصيدك ما يكفيش.',
  LOGIN_REQUIRED: 'ادخل برقم تليفونك الأول.',
  WRONG_CODE: 'الرمز غلط ولا وقته كمّل.',
  TOO_MANY_CODES: 'طلبت رموز واجدة. استنى 15 دقيقة وجرّب.',
  TOO_MANY_REQUESTS: 'استنى شوية وجرّب مرة ثانية.',
  CART_FULL: 'السلة فيها 10 بطاقات مختلفة، وهذا الحد.',
  QUANTITY_LIMIT: 'أكثر حاجة 10 من نفس البطاقة.',
  ACCOUNT_BUSY: 'عندك طلب مازال يتنفذ ولا فلوس مازالت ما رجعتش. استنى لين يكمل وجرّب.',
  BALANCE_CHANGED: 'رصيدك تبدّل. راجع المبلغ وجرّب مرة ثانية.',
  NOTHING_TO_REFUND: 'اخترت قبل كيف ترجع فلوسك.',
};
export const message = (e: unknown): string => (e instanceof ApiFail && texts[e.code]) || 'صارت مشكلة عندنا. جرّب مرة ثانية.';
/** The answer says this phone does not own the thing, so asking again will not help. */
export const notMine = (e: unknown): boolean => e instanceof ApiFail && [400, 401, 404].includes(e.status);
