const group = (n: string) => n.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** Written by hand: the phone's own number formatting differs between Android versions. */
export const lyd = (minor: number): string => {
  const [whole, part] = (Math.round(minor / 10) / 100).toFixed(2).split('.') as [string, string];
  return `${group(whole)}.${part}`;
};
export const face = (minor: number, currency: string): string => {
  const [whole, part] = String(minor / 100).split('.') as [string, string | undefined];
  return `${group(whole)}${part ? `.${part}` : ''} ${currency}`;
};
/** Pictures that came with the website, or ones that staff uploaded. */
export const cardPath = (key: string | null): string => (key?.startsWith('u-') ? `/api/v1/images/${key}` : `/cards/${key ?? 'none'}.webp`);

const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
/** Libya is two hours ahead of UTC all year. */
const inLibya = (d: Date) => new Date(d.getTime() + 2 * 3600_000);
export const day = (iso: string): string => { const d = inLibya(new Date(iso)); return `${d.getUTCDate()} ${months[d.getUTCMonth()]}`; };

/** Place name, and how to describe an account from there. */
export const regions: Record<string, { name: string; account: string; flag: string | null }> = {
  US: { name: 'أمريكا', account: 'أمريكي', flag: 'us' },
  SA: { name: 'السعودية', account: 'سعودي', flag: 'sa' },
  AE: { name: 'الإمارات', account: 'إماراتي', flag: 'ae' },
  KW: { name: 'الكويت', account: 'كويتي', flag: 'kw' },
  QA: { name: 'قطر', account: 'قطري', flag: 'qa' },
  GLOBAL: { name: 'عالمية', account: '', flag: null },
};
export const region = (code: string) => regions[code] ?? { name: code, account: '', flag: null };

export type Season = 'snow' | 'sea' | null;
/** Snow from 15 December to 5 January, sea from June to August, by the date in Libya. */
export function season(now = new Date()): Season {
  const d = inLibya(now), month = d.getUTCMonth() + 1, date = d.getUTCDate();
  if ((month === 12 && date >= 15) || (month === 1 && date <= 5)) return 'snow';
  return month >= 6 && month <= 8 ? 'sea' : null;
}

/** The same letter is written in several ways. */
export const plain = (s: string) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[ً-ْ]/g, '').trim();
export const digits = (s: string) => s.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660));

/** Natural size of each payment logo on the website, trimmed to the logo. */
const sizes: Record<string, [w: number, h: number]> = {
  moamalat: [248, 132], sadad: [260, 105], mobicash: [225, 132], edfali: [201, 132], masrafy: [260, 76], sahara: [260, 85], onepay: [150, 132], yussor: [260, 102],
  tadawul: [260, 71], numo: [260, 88], gpay: [201, 132], evo: [216, 132], hawelli: [132, 132], smartpay: [260, 92],
};
/** Wide and square logos get the same area, so none looks louder than the others. */
export function logoSize(key: string): { width: number; height: number } | null {
  const s = sizes[key];
  if (!s) return null;
  const [w, h] = s;
  const k = Math.min(Math.sqrt(2000 / (w * h)), 72 / w, 36 / h);
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

/** Only screens we chose can be opened from a notification, whatever it carries. */
export function pushTarget(data: unknown): '/account' | `/order/${string}` | null {
  const url = (data as { url?: unknown } | null)?.url;
  if (url === '/account') return url;
  const m = typeof url === 'string' ? /^\/order\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(url) : null;
  return m ? `/order/${m[1]!}` : null;
}
