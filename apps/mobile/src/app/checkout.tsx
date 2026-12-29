import type { BalanceView, OrderView, PaymentMethodsView, ProductDetail } from '@leptis/contracts';
import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { CircleAlert, Clock, Gift, Wallet } from 'lucide-react-native';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Field } from '@/components/login';
import { Bar, Btn, CardImg, Empty, Note, Opening, Press, Sum, tap, Txt, Wait, Where } from '@/components/ui';
import { api, ApiFail, message, site } from '@/lib/api';
import { face, logoSize, lyd, region } from '@/lib/format';
import { startPayment } from '@/lib/pay';
import { useShop } from '@/lib/shop';
import { COLUMN, useScreen } from '@/lib/screen';
import { EASE, useT } from '@/theme';

interface Line { variantId: string; slug: string; name: string; region: string; imageKey: string | null; currency: string; faceMinor: number; quantity: number; unitMinor: number | null }

const problems: Record<string, string> = {
  firstName: 'اكتب اسمك، حرفين على الأقل.', lastName: 'اكتب لقبك، حرفين على الأقل.', phone: 'اكتب رقم ليبي صحيح، مثلاً 0912345678.', 'gift.phone': 'اكتب رقم ليبي صحيح، مثلاً 0912345678.', 'gift.message': 'الرسالة طويلة، 200 حرف وبس.',
};

function Way({ on, disabled, onPress, title, text, end, children }: { on: boolean; disabled?: boolean; onPress: () => void; title: string; text: string; end?: ReactNode; children?: ReactNode }) {
  const { c } = useT();
  return (
    <Press shrink={0.99} disabled={disabled} onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }} style={{ padding: 16, borderRadius: 18, borderWidth: 2, borderColor: on ? c.o : c.l, backgroundColor: on ? c.sel : c.p, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? c.o : c.ib, alignItems: 'center', justifyContent: 'center' }}>{on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.o }} />}</View>
        <View style={{ flex: 1 }}><Txt w="s">{title}</Txt><Txt size={14} color="m">{text}</Txt></View>
        {end}
      </View>
      {children}
    </Press>
  );
}

export default function Checkout() {
  const { c } = useT();
  const router = useRouter();
  const bottom = useSafeAreaInsets().bottom;
  const side = useScreen().side(COLUMN);
  const params = useLocalSearchParams<{ card?: string; v?: string; q?: string }>();
  const { cart, open, verified, reload } = useShop();
  const [now, setNow] = useState<Line | null>(null);
  const [pay, setPay] = useState<PaymentMethodsView | null>(null);
  const [form, setForm] = useState({ firstName: '', lastName: '', phone: '', giftPhone: '', giftMessage: '' });
  const [way, setWay] = useState<'EZONE' | 'BALANCE'>('EZONE');
  const [gift, setGift] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [going, setGoing] = useState(false);
  // The same details give the same order, however many times the button is pressed.
  const key = useRef({ body: '', id: '' });

  const loadNow = useCallback(async () => {
    if (!params.card) return;
    const p = await api<ProductDetail>('GET', `/products/${encodeURIComponent(params.card)}`);
    const v = p.variants.find(x => x.id === params.v);
    if (v) setNow({ variantId: v.id, slug: p.slug, name: p.name, region: p.region, imageKey: p.imageKey, currency: v.currency, faceMinor: v.minFaceMinor, quantity: Math.min(10, Math.max(1, Number(params.q) || 1)), unitMinor: v.priceMinor });
  }, [params.card, params.v, params.q]);
  useEffect(() => { open().catch(() => {}); }, [open]);
  useEffect(() => { loadNow().catch(e => setError(message(e))); }, [loadNow]);
  useEffect(() => { api<PaymentMethodsView>('GET', '/payment-methods').then(setPay, () => setPay({ ezone: { available: true, logos: [] } })); }, []);
  useEffect(() => { if (verified) api<BalanceView>('GET', '/balance').then(b => setBalance(b.minor), () => {}); }, [verified]);

  const lines: Line[] | null = params.card ? (now ? [now] : null) : (cart?.items ?? null);
  const total = lines?.every(l => l.unitMinor !== null) ? lines.reduce((s, l) => s + l.unitMinor! * l.quantity, 0) : null;
  const names = { firstName: 'firstName', lastName: 'lastName', phone: 'phone', giftPhone: 'gift.phone', giftMessage: 'gift.message' } as const;
  // Typing in a field takes its complaint away.
  const field = (name: keyof typeof form) => ({ value: form[name], error: errors[names[name]], onChangeText: (v: string) => { setForm(f => ({ ...f, [name]: v })); setErrors(e => ({ ...e, [names[name]]: '' })); } });

  const submit = async () => {
    if (!lines || total === null || going) return;
    const body = {
      items: lines.map(l => ({ variantId: l.variantId, faceMinor: l.faceMinor, quantity: l.quantity })), firstName: form.firstName.trim(), lastName: form.lastName.trim(), phone: form.phone.trim(),
      ...(gift ? { gift: { phone: form.giftPhone.trim(), ...(form.giftMessage.trim() ? { message: form.giftMessage.trim() } : {}) } } : {}), expectedTotalMinor: total,
    };
    setErrors({}); setError(''); setGoing(true);
    try {
      await open();
      const same = JSON.stringify(body);
      if (key.current.body !== same) key.current = { body: same, id: Crypto.randomUUID() };
      const order = await api<OrderView>('POST', '/orders', body, { 'idempotency-key': key.current.id });
      if (way === 'BALANCE') {
        await api('POST', `/orders/${order.id}/payments`, { method: 'BALANCE' });
        void reload().catch(() => {});
        router.replace(`/order/${order.id}`);
        return;
      }
      const r = await startPayment(order.id, id => router.replace(`/pay/${id}`), c.bg);
      if (r === 'PAID') router.replace(`/order/${order.id}`);
      if (!params.card) void reload().catch(() => {});
    } catch (err) {
      setGoing(false);
      if (err instanceof ApiFail && err.code === 'INVALID') {
        const fields = Object.fromEntries((err.details as { field: string }[]).map(d => [d.field, problems[d.field] ?? '']));
        setErrors(fields);
        if (!Object.values(fields).some(Boolean)) setError(message(null));
        return;
      }
      if (err instanceof ApiFail && (err.code === 'PRICE_CHANGED' || err.code === 'IDEMPOTENCY_CONFLICT')) {
        key.current = { body: '', id: '' };
        setError('السعر تبدّل توّا. راجع الإجمالي الجديد واضغط مرة ثانية.');
        if (params.card) void loadNow().catch(() => {}); else void reload().catch(() => {});
        return;
      }
      if (err instanceof ApiFail && err.code === 'ITEM_UNAVAILABLE') { if (params.card) void loadNow().catch(() => {}); else void reload().catch(() => {}); }
      setError(message(err));
    }
  };

  if (lines?.length === 0) return <View style={{ flex: 1, backgroundColor: c.bg }}><Bar title="الدفع" /><Empty icon={CircleAlert} title="ما فيش بطاقة تدفعها"><Link href="/cards" asChild><Btn text="تسوّق البطاقات" /></Link></Empty></View>;
  const enough = balance !== null && total !== null && balance >= total;
  const ezone = pay?.ezone.available ?? true;
  const accounts = [...new Set(lines?.map(l => region(l.region).account).filter(Boolean))];
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Bar title="الدفع" />
      {!lines ? (error ? <Empty icon={CircleAlert} title="ما قدرناش نفتحو الدفع" text={error} /> : <Wait />) : (
        <>
          <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: side, paddingBottom: 24, gap: 14 }}>
            <View style={{ padding: 14, borderRadius: 20, borderWidth: 1, borderColor: c.l, backgroundColor: c.p, gap: 14 }}>
              {lines.map(l => (
                <View key={l.variantId + l.faceMinor} style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
                  <CardImg k={l.imageKey} name={l.name} width={96} radius={9} />
                  <View style={{ flex: 1 }}>
                    <Txt w="s" numberOfLines={1}>بطاقة {l.name}</Txt>
                    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Txt size={15} color="m">{face(l.faceMinor, l.currency)}</Txt><Where code={l.region} /></View>
                    <Txt w="b">{l.unitMinor === null ? 'كمّلت' : `${lyd(l.unitMinor * l.quantity)} د.ل`}{l.quantity > 1 ? <Txt size={14} color="m">  العدد {l.quantity}</Txt> : null}</Txt>
                  </View>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}><Field label="الاسم" {...field('firstName')} autoComplete="given-name" maxLength={40} /></View>
              <View style={{ flex: 1 }}><Field label="اللقب" {...field('lastName')} autoComplete="family-name" maxLength={40} /></View>
            </View>
            <Field label="رقم التليفون" {...field('phone')} keyboardType="phone-pad" autoComplete="tel" placeholder="09X XXXXXXX" maxLength={40} />
            <Press shrink={0.99} accessibilityRole="switch" accessibilityState={{ checked: gift }} onPress={() => { tap(); setGift(!gift); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.l, backgroundColor: c.p }}>
              <Gift size={22} color={c.ol} />
              <View style={{ flex: 1 }}><Txt w="s">ابعثها هدية</Txt><Txt size={14} color="m">نوصلو الكود لشخص ثاني باسمك</Txt></View>
              <View style={{ width: 48, height: 28, borderRadius: 14, padding: 3, backgroundColor: gift ? c.o : c.ib }}>
                <Animated.View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF', transitionProperty: 'transform', transitionDuration: '180ms', transitionTimingFunction: EASE, transform: [{ translateX: gift ? -20 : 0 }] }} />
              </View>
            </Press>
            {gift && (
              <>
                <Field label="رقم تليفونه" {...field('giftPhone')} keyboardType="phone-pad" placeholder="09X XXXXXXX" maxLength={40} />
                <Field label="رسالة منك، لو تبي" {...field('giftMessage')} multiline maxLength={200} style={{ minHeight: 96, paddingTop: 12, textAlignVertical: 'top' }} />
              </>
            )}
            <Txt w="b" size={21} style={{ marginTop: 10 }} accessibilityRole="header">طريقة الدفع</Txt>
            <View accessibilityRole="radiogroup" style={{ gap: 10 }}>
              <Way on={way === 'EZONE'} disabled={!ezone} onPress={() => setWay('EZONE')} title="بطاقتك المصرفية ولا محفظتك" text={ezone ? 'تختار طريقتك في صفحة الدفع الآمنة' : 'واقفة توّا، ترجع بعد شوية'}>
                {ezone && pay && pay.ezone.logos.length > 0 && (
                  // Every payment brand sits in one white box, so the logos read the same in light and dark.
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', columnGap: 16, rowGap: 12, padding: 14, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: c.l }}>
                    {pay.ezone.logos.map(l => { const s = logoSize(l.key); return s && <Image key={l.key} source={{ uri: site(`/pay/${l.key}.webp`) }} style={s} contentFit="contain" accessibilityLabel={l.name} />; })}
                  </View>
                )}
              </Way>
              <Way on={way === 'BALANCE'} disabled={!enough} onPress={() => setWay('BALANCE')} title="رصيد ليبتس كارد" end={<Wallet size={26} color={c.m} />}
                text={!verified || balance === null ? 'للي عنده حساب ورصيد' : enough ? `رصيدك ${lyd(balance)} د.ل` : `رصيدك ${lyd(balance)} د.ل، ناقصك ${lyd((total ?? 0) - balance)} د.ل`} />
            </View>
            {error ? <Note icon={CircleAlert} alert>{error}</Note> : null}
            <Note icon={Clock}>السعر محجوز لك 10 دقائق لما تبدا الدفع، حتى لو تغيّر سعر الدولار.</Note>
            <Txt size={14} color="m">بالضغط على الدفع توافق على <Link href="/terms" style={{ textDecorationLine: 'underline' }}>الشروط</Link>{accounts.length > 0 ? `، وتأكد إن حسابك ${accounts.join(' و')}` : ''}.</Txt>
          </KeyboardAwareScrollView>
          <View style={{ paddingHorizontal: side, paddingTop: 12, paddingBottom: bottom + 12, gap: 10, backgroundColor: c.p, borderTopWidth: 1, borderTopColor: c.l }}>
            <Sum label="الإجمالي" minor={total} />
            <Btn big text={total === null ? 'في بطاقة كمّلت' : `ادفع ${lyd(total)} د.ل`} disabled={total === null || going || (way === 'EZONE' && !ezone)} onPress={submit} />
          </View>
        </>
      )}
      <Opening on={going && way === 'EZONE'} />
    </View>
  );
}
