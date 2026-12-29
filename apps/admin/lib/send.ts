import type { ApiError } from '@leptis/contracts';

export class Fail extends Error {
  constructor(readonly code: string, readonly details?: unknown) { super(code); }
}

export async function send<T = void>(path: string, body: unknown = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new Fail('OFFLINE');
  }
  const text = await res.text();
  let data: unknown;
  try { data = text ? JSON.parse(text) : undefined; } catch { throw new Fail('SERVER'); }
  if (!res.ok) {
    const { error } = (data ?? {}) as Partial<ApiError>;
    if (error?.code === 'NO_SESSION') location.assign('/login');
    throw new Fail(error?.code ?? 'SERVER', error?.details);
  }
  return data as T;
}

const texts: Record<string, string> = {
  OFFLINE: 'ما قدرناش نوصلو للخادم. تأكد من الإنترنت وجرّب.',
  WRONG_LOGIN: 'الاسم ولا كلمة السر ولا الرمز غلط. بعد 5 محاولات الحساب ينقفل 15 دقيقة.',
  WRONG_CODE: 'الرمز غلط. اكتب الرمز اللي ظاهر توّا في التطبيق.',
  WEAK_PASSWORD: 'كلمة السر ما تكونش فيها اسم الدخول.',
  SETUP_EXPIRED: 'الرابط انتهى ولا انستعمل من قبل. اطلب رابط جديد من المالك.',
  NOT_ALLOWED: 'حسابك ما يقدرش يدير هذي.',
  SECOND_PERSON: 'لازم شخص ثاني. اللي بدا ما يقدرش يكمّل بروحه.',
  CHANGE_PENDING: 'في تغيير لنفس الحاجة يستنى في الموافقة. كمّله الأول.',
  CHANGE_STALE: 'القيمة تغيّرت بعد الطلب هذا. ارفضه وابعث واحد جديد.',
  CHANGE_TOO_OLD: 'الطلب قديم. ارفضه وابعث واحد جديد.',
  ALREADY_DECIDED: 'شخص ثاني سبقك وقرّر.',
  NOTHING_TO_CHANGE: 'القيمة هي نفسها، ما في شي يتغيّر.',
  NOTHING_TO_DECIDE: 'الحاجة هذي كملت ولا تغيّرت. حدّث الصفحة.',
  NOTHING_TO_APPROVE: 'السعر تغيّر مرة ثانية. حدّث الصفحة وراجعه.',
  STOP_BEFORE_WARN: 'وقت الإيقاف لازم يكون بعد وقت التنبيه.',
  NO_FEE: 'حدّد عمولة الطريقة الأول، من صفحة الأسعار.',
  NOT_READY: 'مازال في حاجات ناقصة.',
  NOT_IN_REVIEW: 'الدفعة هذي ما عادش تحتاج مراجعة. حدّث الصفحة.',
  SLUG_TAKEN: 'العنوان هذا مستعمل. اختار واحد ثاني.',
  LOGIN_TAKEN: 'اسم الدخول هذا مستعمل.',
  NOT_YOURSELF: 'ما تقدرش تدير هذي لحسابك. خلّي مالك ثاني يديرها.',
  ALREADY_MAPPED: 'البطاقة هذي انضافت من قبل.',
  BAD_IMAGE: 'الصورة هذي ما نفعتش. جرّب صورة ثانية.',
  EZONE_NO_ANSWER: 'Ezone ما ردّش. جرّب بعد شوية.',
  INVALID: 'في خانة مكتوبة غلط.',
  TOO_MANY_REQUESTS: 'استنى شوية وجرّب.',
};
export const message = (e: unknown): string => (e instanceof Fail && texts[e.code]) || 'صارت مشكلة. جرّب مرة ثانية.';
