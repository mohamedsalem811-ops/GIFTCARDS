export const lyd = (minor: number): string => (minor / 1000).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const face = (minor: number, currency: string): string => `${(minor / 100).toLocaleString('en-US')} ${currency}`;
/** Pictures that came with the website, or ones that staff uploaded. */
export const cardSrc = (key: string | null): string => (key?.startsWith('u-') ? `/api/v1/images/${key}` : `/cards/${key ?? 'none'}.webp`);
export const day = (iso: string): string =>
  new Intl.DateTimeFormat('ar-LY-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'Africa/Tripoli' }).format(new Date(iso));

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
export function season(now = new Date(), forced = process.env.SEASON): Season {
  if (forced !== undefined) return forced === 'snow' || forced === 'sea' ? forced : null;
  const [month, date] = new Intl.DateTimeFormat('en-US', { month: 'numeric', day: 'numeric', timeZone: 'Africa/Tripoli' }).format(now).split('/').map(Number) as [number, number];
  if ((month === 12 && date >= 15) || (month === 1 && date <= 5)) return 'snow';
  return month >= 6 && month <= 8 ? 'sea' : null;
}
