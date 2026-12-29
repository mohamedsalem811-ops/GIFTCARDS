import type { OrderView } from '@leptis/contracts';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronDown, CircleAlert, Clock, Undo2 } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Code } from '@/components/code';
import { Login } from '@/components/login';
import { PushAsk } from '@/components/push';
import { Bar, Btn, CardImg, Empty, Note, Opening, Press, Steps, Sum, Tick, Txt, Wait, Where } from '@/components/ui';
import { api, ApiFail, message, notMine, supportUrl } from '@/lib/api';
import { face, lyd } from '@/lib/format';
import { startPayment } from '@/lib/pay';
import { useShop } from '@/lib/shop';
import { COLUMN, useScreen } from '@/lib/screen';
import { useT } from '@/theme';

export default function Order() {
  const { c } = useT();
  const router = useRouter();
  const bottom = useSafeAreaInsets().bottom;
  const side = useScreen().side(COLUMN);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { verified, open } = useShop();
  const [o, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState('');
  const [login, setLogin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [going, setGoing] = useState(false);
  const [how, setHow] = useState('');
  const load = useCallback(async () => { const v = await api<OrderView>('GET', `/orders/${id}`); setOrder(v); return v; }, [id]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, stop = false, n = 0;
    // Asks again while the supplier is still preparing the card: often at first, then slowly.
    const loop = async () => {
      let again = true;
      try { await open(); again = (await load()).status === 'PROCESSING'; setError(''); } catch (e) {
        if (notMine(e)) { again = false; setError('ما لقيناش الطلب هذا في حسابك. افتحه من نفس التليفون اللي طلبت منه، ولا ادخل برقمك.'); }
      }
      if (!stop && again) timer = setTimeout(loop, AppState.currentState !== 'active' ? 8000 : n++ < 20 ? 1500 : 8000);
    };
    void loop();
    return () => { stop = true; clearTimeout(timer); };
  }, [load, open]);

  const refund = async (destination: 'BALANCE' | 'GATEWAY') => {
    setLogin(false); setBusy(true); setError('');
    try { await api('POST', `/orders/${id}/refund`, { destination }); await load(); } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  const pay = async () => {
    setError(''); setGoing(true);
    try { await startPayment(id, next => router.push(`/pay/${next}`), c.bg); } catch (e) {
      setError(e instanceof ApiFail && e.code === 'PRICE_CHANGED' ? 'السعر تبدّل من وقت طلبت. اطلب البطاقة من جديد بالسعر الجديد.' : message(e));
    }
    setGoing(false);
  };

  if (!o) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Bar title="الطلب" />
        {error ? <Empty icon={CircleAlert} title="الطلب مش هنا" text={error}><Link href="/account" replace asChild><Btn text="حسابي" /></Link></Empty> : <Wait />}
      </View>
    );
  }
  const delivered = o.items.filter(i => i.status === 'DELIVERED').length;
  const one = o.items.length === 1;
  const unpaid = o.status === 'AWAITING_PAYMENT' || o.status === 'EXPIRED';
  const title = unpaid ? 'الطلب هذا مازال ما اندفعش' : o.status === 'NEEDS_REVIEW' ? 'نراجعو في دفعتك' : o.status === 'PROCESSING' ? 'تم الدفع، ونجهزو في بطاقتك'
    : delivered === 0 ? 'ما قدرناش نوفرو البطاقة' : one ? 'بطاقتك جاهزة' : 'بطاقاتك جاهزة';
  const brands = [...new Map(o.items.filter(i => i.status !== 'REFUNDED' && i.status !== 'REFUND_PENDING').map(i => [i.name, i])).values()];
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Bar title="الطلب" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: side, paddingBottom: bottom + 24, gap: 14 }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', paddingVertical: 8 }} accessibilityLiveRegion="polite">
          {delivered > 0 && o.status === 'COMPLETED' ? <Tick size={54} /> : o.status === 'COMPLETED' ? <CircleAlert size={46} color={c.ol} /> : <Clock size={46} color={c.ol} />}
          <Txt w="b" size={24} center style={{ marginTop: 8 }} accessibilityRole="header">{title}</Txt>
          <Txt color="m" center>طلب {o.number}{delivered > 0 ? '، محفوظ في «بطاقاتي»' : ''}</Txt>
        </View>
        {error ? <Note icon={CircleAlert} alert>{error}</Note> : null}
        {o.status === 'NEEDS_REVIEW' && <Note icon={CircleAlert}>المبلغ اللي وصلنا مش نفس مبلغ الطلب. نراجعوه ونتواصلو معاك، وما تدفعش مرة ثانية.</Note>}
        {o.refund.chooseMinor > 0 && (
          <View style={{ padding: 18, borderRadius: 22, borderWidth: 1, borderColor: c.l, backgroundColor: c.p }}>
            <Txt w="b" size={20} accessibilityRole="header">عندك {lyd(o.refund.chooseMinor)} د.ل ترجع لك</Txt>
            <Txt color="m" style={{ marginTop: 4, marginBottom: 16 }}>اختار وين ترجع. الرصيد توصله توّا، والرجوع لبطاقتك المصرفية ولا محفظتك يندار باليد وياخذ وقت أطول.</Txt>
            {login ? <Login note="ادخل برقمك باش ينضاف المبلغ لرصيدك." done={() => { void refund('BALANCE'); }} /> : (
              <View style={{ gap: 10 }}>
                <Btn text="لرصيدي توّا" disabled={busy} onPress={() => (verified ? refund('BALANCE') : setLogin(true))} />
                <Btn kind="line" text="لنفس طريقة الدفع" disabled={busy} onPress={() => refund('GATEWAY')} />
              </View>
            )}
          </View>
        )}
        {o.status === 'PROCESSING' && <PushAsk />}
        {o.refund.sendingMinor > 0 && <Note icon={Undo2}>{lyd(o.refund.sendingMinor)} د.ل راجعة لطريقة الدفع اللي دفعت بيها.</Note>}
        {!unpaid && o.status !== 'NEEDS_REVIEW' ? o.items.map(i => <Code key={i.id} orderId={o.id} item={i} />) : (
          <View style={{ padding: 14, borderRadius: 20, borderWidth: 1, borderColor: c.l, backgroundColor: c.p, gap: 12 }}>
            {o.items.map(i => (
              <View key={i.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <CardImg k={i.imageKey} name={i.name} width={84} radius={8} />
                <View style={{ flex: 1 }}><Txt w="s" numberOfLines={1}>بطاقة {i.name}</Txt><View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Txt size={15} color="m">{face(i.faceMinor, i.currency)}</Txt><Where code={i.region} /></View></View>
                <Txt w="b">{lyd(i.priceMinor)} د.ل</Txt>
              </View>
            ))}
          </View>
        )}
        {unpaid ? (
          <View style={{ gap: 12, marginTop: 4 }}><Sum label="الإجمالي" minor={o.totalMinor} /><Btn big text="كمّل الدفع" onPress={pay} /></View>
        ) : (
          <>
            {brands.map(b => {
              const shown = brands.length === 1 ? how !== 'shut' : how === b.id;
              return (
                <View key={b.id} style={{ borderTopWidth: 1, borderTopColor: c.l }}>
                  <Press shrink={1} accessibilityRole="button" accessibilityState={{ expanded: shown }} onPress={() => setHow(brands.length === 1 ? (shown ? 'shut' : '') : shown ? '' : b.id)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 15 }}>
                    <Txt w="s" size={18}>{brands.length === 1 ? 'كيف تستعمله' : `كيف تستعمل ${b.name}`}</Txt><ChevronDown size={21} color={c.m} style={{ transform: [{ rotate: shown ? '180deg' : '0deg' }] }} />
                  </Press>
                  {shown && <View style={{ paddingBottom: 14 }}><Steps text={b.redeemAr} /></View>}
                </View>
              );
            })}
            <View style={{ borderTopWidth: 1, borderTopColor: c.l, paddingTop: 14, gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Txt color="m">دفعت</Txt><Txt w="b">{lyd(o.totalMinor)} د.ل</Txt></View>
              {o.paidMethod && <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Txt color="m">الطريقة</Txt><Txt w="s">{o.paidMethod}</Txt></View>}
              {o.giftTo && <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Txt color="m">هدية لرقم</Txt><Txt w="s">{o.giftTo.replace('+218', '0')}</Txt></View>}
            </View>
            {delivered > 0 && supportUrl && <Press accessibilityRole="link" onPress={() => { void Linking.openURL(supportUrl!); }} style={{ paddingVertical: 10 }}><Txt w="s" color="ol">الكود ما خدمش؟</Txt></Press>}
          </>
        )}
      </ScrollView>
      <Opening on={going} />
    </View>
  );
}
