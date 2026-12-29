import type { ChangeKind } from '@leptis/contracts';
import { count, lyd, payStatus, pct, rate, region, roles, supplierName, usd } from './format';

export const kindNames: Record<ChangeKind, string> = {
  PRICING: 'إعدادات السعر', LIMITS: 'حدود البيع', CATEGORY_MARGIN: 'هامش قسم', PRODUCT_MARGIN: 'هامش منتج', FEE: 'عمولة طريقة دفع', RATE: 'سعر الدولار بالصك', WRONG_AMOUNT: 'مبلغ وصل غلط',
  SUPPLIER_REFUSED: 'المورّد أكّد إنه ما بعثش البطاقة',
};
const money = (v: unknown) => (typeof v === 'number' ? `${lyd(v)} د.ل` : 'بلا حد');
const percent = (v: unknown) => (typeof v === 'number' ? pct(v) : 'مش محدّد');
const hours = (v: unknown) => count(Number(v), 'ساعة', 'ساعتين', 'ساعات');
const yes = (v: unknown) => (v ? 'نعم' : 'لا');
const open = (v: unknown) => (v ? 'شغّال' : 'واقف');
const text = (v: unknown): string => (v === null || v === undefined || v === '' ? '—' : Array.isArray(v) ? v.map(text).join('، ') || '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const looks: Record<string, string> = { AUTO: 'حسب التاريخ', NONE: 'بدون', SNOW: 'ثلج', SEA: 'صيف' };
const fields: Record<string, [name: string, show: (v: unknown) => string]> = {
  marginBps: ['هامش الربح', percent], feeBps: ['العمولة', percent], bufferBps: ['هامش الأمان', percent], maxDropBps: ['أقصى هبوط تلقائي', percent], maxRiseBps: ['أقصى ارتفاع تلقائي', percent],
  warnAfterHours: ['نبّهني لو السعر أقدم من', hours], stopAfterHours: ['وقّف البيع لو السعر أقدم من', hours], maxCostDropBps: ['أقصى هبوط لتكلفة المورّد', percent], priceHoldMinutes: ['تثبيت السعر للزبون', v => count(Number(v), 'دقيقة', 'دقيقتين', 'دقائق')],
  storeDailyCapMinor: ['سقف مبيعات اليوم', money], guestDailyLimitMinor: ['حد الزبون بلا حساب', money], verifiedDailyLimitMinor: ['حد الزبون برقم مؤكد', money],
  rateMicro: ['السعر', v => `${rate(Number(v))} د.ل`], receivedMinor: ['المبلغ اللي وصل فعلاً', money], status: ['حالة الدفعة', v => payStatus[String(v)]?.[0] ?? String(v)],
  launched: ['المتجر مفتوح', yes], ezoneOpen: ['الدفع', open], supplierOpen: ['الشراء من المورّد', open], isEnabled: ['شغّال', yes], isActive: ['شغّال', yes], supplierStaleHours: ['وقّف الشراء لو المزامنة أقدم من', hours],
  alertPhone: ['رقم التنبيهات', text], testPhones: ['أرقام التجربة', text],
  season: ['المظهر', v => looks[String(v)] ?? text(v)], until: ['آخر يوم', text], name: ['الاسم', text], role: ['الدور', v => roles[String(v)] ?? String(v)], note: ['ملاحظة', text], isDone: ['تم', yes], added: ['انضاف', String], gatewayRef: ['رقم العملية', text], costRatio: ['التكلفة من القيمة', v => pct(Math.round(Number(v) * 10_000))],
  value: ['القيمة', text], region: ['المنطقة', v => region(String(v)).name], category: ['القسم', text], search: ['كلمات البحث', text], color: ['اللون', text], aboutAr: ['النبذة', text], redeemAr: ['طريقة الاستعمال', text], termsAr: ['الشروط', text], imageKey: ['الصورة', () => 'صورة جديدة'], sort: ['الترتيب', text], codes: ['الترتيب', text],
  cents: ['الحد', v => usd(Number(v))], amountMinor: ['المبلغ', money],
  supplier: ['المورّد', v => supplierName(String(v))], reference: ['رقم الشراء', String],
};
export function changeLines(before: Record<string, unknown>, after: Record<string, unknown>): { name: string; old: string | null; now: string | null }[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].map(k => {
    const [name, show] = fields[k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())] ?? [k, text];
    return { name, old: k in before ? show(before[k]) : null, now: k in after ? show(after[k]) : null };
  });
}
