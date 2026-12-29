export { cardSrc, face, lyd, region, regions } from '../../web/lib/format';

export const pct = (bps: number): string => `${bps / 100}%`;
export const rate = (micro: number): string => (micro / 1_000_000).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
export const usd = (cents: number): string => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const when = (iso: string): string =>
  new Intl.DateTimeFormat('ar-LY-u-nu-latn', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Tripoli' }).format(new Date(iso));
export const ago = (iso: string | null, now = Date.now()): string => {
  if (!iso) return 'ولا مرة';
  const m = Math.round((now - Date.parse(iso)) / 60_000);
  if (m < 1) return 'توّا';
  if (m < 60) return `قبل ${count(m, 'دقيقة', 'دقيقتين', 'دقائق')}`;
  if (m < 48 * 60) return `قبل ${count(Math.round(m / 60), 'ساعة', 'ساعتين', 'ساعات')}`;
  return `قبل ${count(Math.round(m / 1440), 'يوم', 'يومين', 'أيام')}`;
};
/** Arabic counts: one and two have their own word, 3 to 10 take the plural, and the rest take the single form. */
export const count = (n: number, one: string, two: string, few: string): string => (n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${one}`);
export const cards = (n: number): string => count(n, 'بطاقة', 'بطاقتين', 'بطاقات');
export const supplierName = (code: string): string => (code === 'simulated' ? 'المورّد التجريبي' : code);
/** Reads a number a person typed, with Arabic digits and either kind of decimal mark. */
export const typed = (s: string): number | null => {
  const t = s.trim().replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[٫]/g, '.').replace(/[,٬\s]/g, '');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};

export const orderStatus: Record<string, [text: string, tone: 'ok' | 'wait' | 'off' | 'no']> = {
  AWAITING_PAYMENT: ['يستنى في الدفع', 'off'], EXPIRED: ['ما اندفعش', 'off'], PROCESSING: ['قيد التنفيذ', 'wait'], NEEDS_REVIEW: ['يستنى فيك', 'no'], COMPLETED: ['وصلت', 'ok'],
};
export const itemStatus: Record<string, [text: string, tone: 'ok' | 'wait' | 'off' | 'no']> = {
  PENDING: ['مازال ما بداش', 'off'], PROCESSING: ['قيد التنفيذ', 'wait'], DELIVERED: ['وصلت', 'ok'], REFUND_PENDING: ['فلوسها راجعة', 'wait'], REFUNDED: ['رجعت فلوسها', 'off'],
};
export const payStatus: Record<string, [text: string, tone: 'ok' | 'wait' | 'off' | 'no']> = {
  PENDING: ['مفتوح', 'wait'], PAID: ['مدفوع', 'ok'], PAID_LATE: ['مدفوع بعد الوقت', 'ok'], PAID_DUPLICATE: ['مدفوع زايد، يرجع', 'wait'], EXPIRED: ['انتهى', 'off'], FAILED: ['ما تمّش', 'off'], REVIEW: ['المبلغ مش مطابق', 'no'],
};
export const sourceStatus: Record<string, [text: string, tone: 'ok' | 'wait' | 'off' | 'no']> = {
  SENT: ['انبعث', 'wait'], PROCESSING: ['المورّد يجهّز فيها', 'wait'], UNKNOWN: ['ما نعرفوش', 'no'], DELIVERED: ['وصلت', 'ok'], REJECTED: ['رفضها', 'off'],
};
export const attention: Record<string, string> = {
  MISMATCH: 'المبلغ المدفوع مش نفس مبلغ الطلب', SUPPLIER_NO_ANSWER: 'المورّد ما ردّش، ومازلنا نسألوا فيه', DUPLICATE_CODE: 'المورّد بعث كود موجود عندنا من قبل',
};
export const refundReason: Record<string, string> = {
  NOT_AVAILABLE: 'المورّد ما وفّرهاش', PAID_TOO_LATE: 'اندفع بعد ما تغيّر السعر', DUPLICATE_PAYMENT: 'اندفع مرتين', WRONG_AMOUNT: 'المبلغ المدفوع غلط',
};
export const roles: Record<string, string> = { OWNER: 'مالك', MANAGER: 'مدير', SUPPORT: 'خدمة الزبائن' };
export const productProblem: Record<string, string> = { NO_IMAGE: 'ناقص صورة', NO_STEPS: 'ناقص طريقة الاستعمال', NO_MARGIN: 'ناقص هامش', NO_SOURCE: 'فيه قيمة بلا مورّد', NO_VALUES: 'ما فيه ولا قيمة' };

export const launchItems: Record<string, [title: string, how: string]> = {
  RATE_FRESH: ['سعر الصك يتحدّث', 'وصل سعر خلال آخر 24 ساعة'],
  MARGINS: ['كل منتج معروض عنده هامش', 'هامش عام، ولا للقسم، ولا للمنتج'],
  PRICE_GUARDS: ['حدود السعر مضبوطة', 'أمان 1% أو أكثر، هبوط لين 3%، ارتفاع لين 10%، والإيقاف بعد 36 ساعة'],
  FEES_CONTRACT: ['العمولات نفس عقد Ezone Pay', 'راجع عمولة كل طريقة مع العقد'],
  EZONE_LIVE: ['مفتاح Ezone Pay الحقيقي يخدم', 'اللوحة تسأل Ezone وتستنى الرد'],
  EZONE_NOTICES: ['إشعارات Ezone توصل بتوقيع صحيح', 'وصل إشعار خلال آخر 7 أيام'],
  METHODS_READY: ['كل طريقة دفع شغّالة عندها عمولة وشعار', ''],
  METHODS_MATCH: ['طرقنا موجودة كلها عند Ezone', 'نقارنوها بقائمة Ezone'],
  SUPPLIER_REAL: ['المورّد الحقيقي مربوط', 'توّا مربوط بالمورّد التجريبي'],
  SYNC_OK: ['آخر مزامنة مع المورّد ناجحة', ''],
  PRODUCTS_READY: ['كل منتج معروض كامل', 'صورة، طريقة استعمال، ومورّد لكل قيمة'],
  SUPPLIER_BALANCE: ['رصيد المورّد فوق حد التنبيه', 'حدّد الحد من صفحة المورّد'],
  EZONE_PAGE: ['شعارنا ورقم الدعم ظاهرين في صفحة Ezone', 'افتح رابط دفع وشوفه بعينك'],
  REAL_PURCHASES: ['شراء حقيقي صغير من كل طريقة دفع', ''],
  REAL_REFUND: ['مرتجع حقيقي واحد، وسحب وصل للمصرف', ''],
  PICTURE_RIGHTS: ['عندنا حق نستعملو صور البطاقات', 'تأكيد مكتوب من المورّد'],
  SUPPLIER_LIBYA: ['المورّد موافق كتابياً على البيع في ليبيا', ''],
  BUYER_LIMITS: ['حد الشراء اليومي للزبون محدّد', 'الحدود من صفحة الأسعار، وبعدها أكّد هنا'],
  STORE_CAP: ['سقف مبيعات اليوم محدّد', 'السقف من صفحة الأسعار، وبعدها أكّد هنا'],
  SUPPORT_AND_TERMS: ['الدعم والشروط والاسترجاع والخصوصية جاهزين', ''],
  MESSAGES: ['الرسائل النصية توصل', 'توّا الرسائل تنكتب في السجل بس'],
  STOPS_TRIED: ['أزرار الإيقاف مجرّبة', 'طفّي وشغّل الدفع والشراء مرة كل 7 أيام'],
  TWO_PEOPLE: ['شخصين على الأقل يقدروا يوافقوا', 'مالك ولا مدير، وكل واحد بحسابه'],
  SECOND_STEP: ['كل الحسابات بخطوة دخول ثانية', 'أي دعوة مازالت ما كمّلتش توقّف البند هذا'],
  BOOKS_OK: ['الحسابات مطابقة', 'مطابقة ناجحة خلال آخر 36 ساعة'],
  NO_SECRETS: ['لا مفاتيح سرية في المستودع ولا في الصفحات', ''],
  BACKUP_RESTORED: ['استرجعنا نسخة احتياطية بنجاح', 'التأكيد يخدم 30 يوم'],
  OUTSIDE_TEST: ['جهة مستقلة جرّبت تخترق المتجر', 'بلا ثغرات كبيرة مفتوحة'],
};
export const bookProblem: Record<string, string> = {
  PAID_NOT_IN_BOOKS: 'طلب مدفوع ومش مسجّل في الدفتر', DELIVERED_NOT_IN_BOOKS: 'بطاقة وصلت ومش مسجّلة في الدفتر', LATE_DELIVERY: 'طلب مدفوع من أكثر من 24 ساعة ومازال ما وصلش',
  ORDERS_TOTAL: 'مجموع الطلبات المفتوحة مش مطابق', REFUNDS_TOTAL: 'مجموع المرتجعات مش مطابق', GATEWAY_DIFFERS: 'Ezone يقول حاجة ثانية', GATEWAY_NO_ANSWER: 'Ezone ما ردّش',
};
