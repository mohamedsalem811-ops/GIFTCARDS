import { pathToFileURL } from 'node:url';
import { demoCatalog } from '@leptis/suppliers';
import { loadConfig } from '../config.js';
import { createServices, type Services } from '../services.js';
import { setSettings } from '../settings.js';

type Brand = [sku: string, slug: string, name: string, category: string, region: string, image: string, search: string];
const brands: Brand[] = [
  ['PSN-US', 'playstation', 'PlayStation', 'games', 'US', 'ps', 'بلايستيشن بلاي ستيشن سوني ps4 ps5 psn'],
  ['APPLE-US', 'apple', 'Apple', 'apps', 'US', 'apple', 'ابل آبل ايتونز itunes ايفون'],
  ['STEAM-US', 'steam', 'Steam', 'games', 'US', 'steam', 'ستيم'],
  ['GPLAY-US', 'google-play', 'Google Play', 'apps', 'US', 'gplay', 'جوجل بلاي قوقل بلاي'],
  ['PUBG-GL', 'pubg-mobile', 'PUBG Mobile', 'games', 'GLOBAL', 'pubg', 'ببجي شدات uc'],
  ['FF-GL', 'free-fire', 'Free Fire', 'games', 'GLOBAL', 'ff', 'فري فاير جواهر'],
  ['XBOX-US', 'xbox', 'Xbox', 'games', 'US', 'xbox', 'اكس بوكس إكس بوكس'],
  ['ROBLOX-US', 'roblox', 'Roblox', 'games', 'US', 'roblox', 'روبلوكس'],
  ['NETFLIX-US', 'netflix', 'Netflix', 'media', 'US', 'netflix', 'نتفليكس نتفلكس'],
  ['SPOTIFY-US', 'spotify', 'Spotify', 'media', 'US', 'spotify', 'سبوتيفاي'],
  ['NINTENDO-US', 'nintendo-eshop', 'Nintendo eShop', 'games', 'US', 'nintendo', 'نينتندو'],
  ['DISCORD-US', 'discord', 'Discord', 'apps', 'US', 'discord', 'ديسكورد'],
  ['TWITCH-US', 'twitch', 'Twitch', 'media', 'US', 'twitch', 'تويتش'],
  ['VALORANT-US', 'valorant', 'Valorant', 'games', 'US', 'valorant', 'فالورانت'],
];
const wallet = (where: string, what: string) => `${where}\n${what}\nألصق الكود وأكّد، والرصيد ينضاف لحسابك.`;
/** Example texts. The real ones come from the supplier's own terms for each card. */
const texts: Record<string, [color: string, about: string, redeem: string]> = {
  playstation: ['#00439C', 'تعبّي محفظة PlayStation Store بالقيمة اللي تختارها. تقدر تشري بيها ألعاب PS5 وPS4 والإضافات واشتراك PlayStation Plus.', wallet('افتح PlayStation Store من الجهاز ولا من الموقع.', 'من القائمة اختار «استرداد الكود».')],
  apple: ['#1D1D1F', 'رصيد لحساب Apple. تشري بيه تطبيقات وألعاب واشتراكات ومساحة iCloud.', wallet('افتح App Store واضغط على صورتك.', 'اختار «استرداد بطاقة هدايا أو كود».')],
  steam: ['#16202D', 'رصيد لمحفظة Steam. تشري بيه ألعاب الكمبيوتر والإضافات.', wallet('افتح Steam وادخل بحسابك.', 'من قائمة «الألعاب» اختار «استرداد كود محفظة Steam».')],
  'google-play': ['#01573B', 'رصيد لحساب Google Play. تشري بيه تطبيقات وألعاب ومشتريات داخلها.', wallet('افتح تطبيق Google Play واضغط على صورتك.', 'اختار «الدفعات والاشتراكات»، وبعدها «استرداد الكود».')],
  xbox: ['#0E5A0E', 'رصيد لحساب Microsoft. تشري بيه ألعاب Xbox والإضافات والاشتراكات.', wallet('افتح المتجر في جهاز Xbox، ولا ادخل لحساب Microsoft.', 'اختار «استرداد كود».')],
  roblox: ['#232527', 'رصيد لحساب Roblox. تشري بيه Robux ولا اشتراك Premium.', wallet('ادخل لحسابك في موقع Roblox.', 'افتح صفحة Gift Cards واختار Redeem.')],
  netflix: ['#831010', 'رصيد لحساب Netflix يندفع بيه الاشتراك كل شهر.', wallet('ادخل لحسابك في موقع Netflix.', 'افتح صفحة استرداد بطاقة الهدايا.')],
  spotify: ['#0F5C2E', 'اشتراك Spotify Premium من غير إعلانات. ما يخدمش مع اشتراك العائلة.', wallet('ادخل لحسابك في موقع Spotify.', 'افتح صفحة Redeem.')],
  'nintendo-eshop': ['#A5000F', 'رصيد لمتجر Nintendo eShop. تشري بيه ألعاب Switch والإضافات.', wallet('افتح Nintendo eShop من الجهاز.', 'اختار «Enter Code».')],
  discord: ['#404EED', 'هدية Discord Nitro لحسابك.', 'افتح Discord وادخل بحسابك.\nمن الإعدادات اختار «Gift Inventory».\nألصق الكود وأكّد.'],
  twitch: ['#5C16C5', 'رصيد لحساب Twitch. تشترك بيه في القنوات اللي تحبها.', wallet('ادخل لحسابك في موقع Twitch.', 'افتح صفحة Redeem.')],
  valorant: ['#A8222D', 'رصيد لحساب Riot. تشري بيه نقاط Valorant.', wallet('افتح اللعبة وادخل للمتجر.', 'اختار «Prepaid Cards & Codes».')],
  'pubg-mobile': ['#3B2F14', 'شدّات لحسابك في PUBG Mobile. تحتاج رقم اللاعب متاعك.', 'خود رقم اللاعب من صفحتك في اللعبة.\nافتح صفحة الشحن الرسمية للعبة.\nاكتب رقم اللاعب، وألصق الكود وأكّد.'],
  'free-fire': ['#5B2A0A', 'جواهر لحسابك في Free Fire. تحتاج رقم اللاعب متاعك.', 'خود رقم اللاعب من صفحتك في اللعبة.\nافتح صفحة الشحن الرسمية للعبة.\nاكتب رقم اللاعب، وألصق الكود وأكّد.'],
};
const methods: [number, string, string][] = [
  [1, 'moamalat', 'معاملات'], [2, 'sadad', 'سداد'], [3, 'mobicash', 'موبي كاش'], [4, 'edfali', 'ادفعلي'], [5, 'masrafy', 'مصرفي باي'],
  [6, 'sahara', 'صحارى باي'], [7, 'onepay', 'ون باي'], [8, 'yussor', 'يسر باي'], [9, 'tadawul', 'تداول'], [10, 'numo', 'نمو باي'],
  [11, 'gpay', 'جي باي'], [12, 'evo', 'إيفو'], [13, 'hawelli', 'حوّلي'], [14, 'smartpay', 'سمارت باي'], [15, 'yussor', 'يسر باي كيو آر'],
];

/** Demo shop. Rate, margin and fees are examples, not real numbers. */
export async function seed(s: Services): Promise<void> {
  const { db } = s;
  await db.query(`INSERT INTO categories(code, name_ar, sort) VALUES('games','ألعاب',1),('apps','تطبيقات',2),('media','أفلام وموسيقى',3) ON CONFLICT DO NOTHING`);
  await s.suppliers.sync('simulated');
  const items = demoCatalog();
  for (const [n, [sku, slug, name, category, region, image, search]] of brands.entries()) {
    const b = await db.one<{ id: string }>(
      `INSERT INTO brands(slug, name, category, search, color, about_ar, redeem_ar, terms_ar) VALUES($1,$2,$3,$4,$5,$6,$7,'الكود يُستعمل مرة وحدة، وما يترجعش بعد ما تكشفه إلا لو ما خدمش.')
       ON CONFLICT (slug) DO UPDATE SET search=EXCLUDED.search, color=EXCLUDED.color, about_ar=EXCLUDED.about_ar, redeem_ar=EXCLUDED.redeem_ar RETURNING id`,
      [slug, name, category, search, ...texts[slug]!]);
    const p = await db.one<{ id: string }>(
      `INSERT INTO products(service, brand_id, region, image_key, sort, is_active) VALUES('GIFT_CARD',$1,$2,$3,$4,true)
       ON CONFLICT (service, brand_id, region) DO UPDATE SET image_key=EXCLUDED.image_key RETURNING id`, [b!.id, region, image, n]);
    for (const i of items.filter(x => x.sku.startsWith(`${sku}-`))) {
      const v = await db.one<{ id: string }>(
        `INSERT INTO variants(product_id, face_ccy, min_minor, max_minor, is_active) VALUES($1,$2,$3,$4,true)
         ON CONFLICT (product_id, face_ccy, min_minor, max_minor) DO UPDATE SET is_active=true RETURNING id`, [p!.id, i.currency, i.minFaceMinor, i.maxFaceMinor]);
      await s.suppliers.map('simulated', i.sku, v!.id, 'seed');
    }
  }
  for (const [n, [id, logo, name]] of methods.entries()) {
    await db.query(
      `INSERT INTO payment_methods(code, gateway, gateway_method_id, name_ar, logo_key, fee_bps, is_enabled, sort) VALUES($1,'EZONE',$2,$3,$4,100,true,$5) ON CONFLICT DO NOTHING`,
      [`ezone-${id}`, id, name, logo, n]);
  }
  await setSettings(db, 'pricing', { marginBps: 400 }, 'seed');
  await s.rates.setManually(11_500_000n, 'seed');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const config = loadConfig();
  if (config.NODE_ENV === 'production') throw new Error('The demo shop must not be loaded in production');
  const s = createServices(config);
  await seed(s);
  await s.db.close();
  console.log('demo shop ready');
}
