import type { ApiError } from '@leptis/contracts';

export class ApiFail extends Error {
  constructor(readonly status: number, readonly code: string, readonly details?: unknown) {
    super(code);
  }
}

export async function api<T = void>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new ApiFail(0, 'OFFLINE');
  }
  const text = await res.text();
  let data: unknown;
  try { data = text ? JSON.parse(text) : undefined; } catch { throw new ApiFail(res.status, 'SERVER'); }
  if (!res.ok) {
    const { error } = (data ?? {}) as Partial<ApiError>;
    throw new ApiFail(res.status, error?.code ?? 'SERVER', error?.details);
  }
  return data as T;
}

const texts: Record<string, string> = {
  OFFLINE: 'ما قدرناش نوصلو للموقع. تأكد من الإنترنت وجرّب مرة ثانية.',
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
