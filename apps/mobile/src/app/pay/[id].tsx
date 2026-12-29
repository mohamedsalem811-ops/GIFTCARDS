import type { OrderView, PaymentView } from '@leptis/contracts';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { CircleAlert, CircleX, Clock, CreditCard } from 'lucide-react-native';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, ScrollView, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PushAsk } from '@/components/push';
import { Bar, Btn, CardImg, cheer, Mark, Note, Opening, Tick, Txt, Where } from '@/components/ui';
import { api, ApiFail, message, notMine, supportUrl } from '@/lib/api';
import { face, lyd } from '@/lib/format';
import { closePaymentPage, startPayment } from '@/lib/pay';
import { useShop } from '@/lib/shop';
import { COLUMN, useScreen } from '@/lib/screen';
import { BOTH, useT } from '@/theme';

type State = 'wait' | 'late' | 'fail' | 'review' | 'done' | 'lost';
const LATE_AFTER = 30_000;

export function Receipt({ order }: { order: OrderView }) {
  const { c } = useT();
  return (
    <View style={{ padding: 14, borderRadius: 20, borderWidth: 1, borderColor: c.l, backgroundColor: c.p, gap: 12 }}>
      {order.items.map(i => (
        <View key={i.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <CardImg k={i.imageKey} name={i.name} width={84} radius={8} />
          <View style={{ flex: 1 }}><Txt w="s" numberOfLines={1}>بطاقة {i.name}</Txt><View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Txt size={15} color="m">{face(i.faceMinor, i.currency)}</Txt><Where code={i.region} /></View></View>
          <Txt w="b">{lyd(i.priceMinor)} د.ل</Txt>
        </View>
      ))}
      <View style={{ borderTopWidth: 1, borderTopColor: c.l, paddingTop: 10, gap: 4 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Txt size={15} color="m">رقم الطلب</Txt><Txt size={15}>{order.number}</Txt></View>
        {order.items.length > 1 && <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Txt size={15} color="m">الإجمالي</Txt><Txt w="b" size={15}>{lyd(order.totalMinor)} د.ل</Txt></View>}
      </View>
    </View>
  );
}

/** A bank card on one side, our mark on the other, and what is happening between them. */
function Ends({ children }: { children: ReactNode }) {
  const { c } = useT();
  const box = { width: 78, height: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: c.l, backgroundColor: c.p } as const;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, height: 66 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={box}><CreditCard size={28} color={c.t} /></View>
      <View style={{ width: 110, height: 30, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ position: 'absolute', left: 0, right: 0, top: 14, borderTopWidth: 2, borderStyle: 'dashed', borderColor: c.ib }} />
        {children}
      </View>
      <View style={box}><Mark size={32} /></View>
    </View>
  );
}
function Dot() {
  const { c } = useT();
  const still = useReducedMotion();
  // The app is right to left: the dot leaves the bank card on the right and reaches our mark on the left.
  return <Animated.View style={[{ position: 'absolute', right: 0, top: 9, width: 12, height: 12, borderRadius: 6, backgroundColor: c.o }, !still && { animationName: { from: { transform: [{ translateX: 0 }] }, to: { transform: [{ translateX: -98 }] } }, animationDuration: '1.4s', animationTimingFunction: BOTH, animationIterationCount: 'infinite' }]} />;
}
function Mid({ icon: Icon }: { icon: typeof Clock }) {
  const { c } = useT();
  return <View style={{ paddingHorizontal: 8, backgroundColor: c.bg }}><Icon size={28} color={c.ol} /></View>;
}

export default function Verify() {
  const { c } = useT();
  const router = useRouter();
  const bottom = useSafeAreaInsets().bottom;
  const side = useScreen().side(COLUMN);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { reload } = useShop();
  const [state, setState] = useState<State>('wait');
  const [order, setOrder] = useState<OrderView | null>(null);
  const [busy, setBusy] = useState(false);
  const [going, setGoing] = useState(false);
  const [error, setError] = useState('');
  const started = useRef(0);
  const orderId = useRef('');

  const check = useCallback(async (): Promise<State> => {
    let next: State;
    try {
      const p = await api<PaymentView>('GET', `/payments/${id}`);
      if (!orderId.current) {
        orderId.current = p.orderId;
        api<OrderView>('GET', `/orders/${p.orderId}`).then(setOrder, () => { orderId.current = ''; });
      }
      next = p.state === 'PAID' ? 'done' : p.state === 'NOT_PAID' ? 'fail' : p.state === 'REVIEW' ? 'review' : Date.now() - started.current > LATE_AFTER ? 'late' : 'wait';
    } catch (e) {
      // This phone does not own the payment. Anything else is a connection problem, so keep waiting.
      next = notMine(e) ? 'lost' : Date.now() - started.current > LATE_AFTER ? 'late' : 'wait';
    }
    setState(next);
    return next;
  }, [id]);

  useEffect(() => {
    started.current ||= Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined, stop = false, running = false;
    const loop = async () => {
      // While the payment page covers the app, there is nothing to show, so the app does not ask.
      if (running || AppState.currentState !== 'active') return;
      running = true;
      const s = await check();
      running = false;
      if (!stop && (s === 'wait' || s === 'late')) timer = setTimeout(loop, s === 'wait' ? 2000 : 6000);
    };
    void loop();
    const back = AppState.addEventListener('change', v => { if (v === 'active') { clearTimeout(timer); void loop(); } });
    return () => { stop = true; clearTimeout(timer); back.remove(); };
  }, [check]);
  useEffect(() => { if (state === 'done') { cheer(); void reload().catch(() => {}); } }, [state, reload]);
  // On iPhone the app keeps checking under the payment page, and closes it once there is an answer.
  useEffect(() => { if (state === 'done' || state === 'fail' || state === 'review') closePaymentPage(); }, [state]);

  const ask = async () => { setBusy(true); await check(); setBusy(false); };
  const retry = async () => {
    setError(''); setGoing(true);
    try { await startPayment(orderId.current, next => router.replace(`/pay/${next}`), c.bg); } catch (e) {
      setError(e instanceof ApiFail && e.code === 'PRICE_CHANGED' ? 'السعر تبدّل من وقت طلبت. اطلب البطاقة من جديد بالسعر الجديد.' : message(e));
    }
    setGoing(false);
  };

  const text: Record<State, [art: ReactNode, title: string, body: string]> = {
    wait: [<Ends key="w"><Dot /></Ends>, 'نتأكدو من دفعتك', 'عادة تاخذ ثواني. خليك هنا، وما تدفعش مرة ثانية.'],
    late: [<Ends key="l"><Mid icon={Clock} /></Ends>, 'دفعتك مازالت تتأكد', 'التأكيد تأخر شوية. تقدر تسكّر التطبيق، ونبعثولك رسالة أول ما البطاقة تجهز.'],
    review: [<Ends key="r"><Mid icon={Clock} /></Ends>, 'نراجعو في دفعتك', 'المبلغ اللي وصلنا مش نفس مبلغ الطلب. نراجعوه ونتواصلو معاك، وما تدفعش مرة ثانية.'],
    fail: [<Ends key="f"><Mid icon={CircleX} /></Ends>, 'ما وصلتناش الدفعة', 'طلبك مازال محفوظ. جرّب مرة ثانية، ولا اختار طريقة دفع غيرها.'],
    done: [<View key="d" style={{ height: 66, alignItems: 'center', justifyContent: 'center' }}><Tick size={62} /></View>, 'تم الدفع', 'الكود وطريقة الاستعمال في صفحة الطلب.'],
    lost: [<Ends key="x"><Mid icon={CircleX} /></Ends>, 'ما لقيناش الدفعة هذي هنا', 'افتحها من نفس التليفون اللي دفعت منه، ولا ادخل لحسابك.'],
  };
  const [art, title, body] = text[state];
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Bar title="الدفع" back={() => router.replace('/')} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: side, paddingTop: 22, paddingBottom: 24, gap: 14 }}>
        <View accessibilityLiveRegion="polite" style={{ alignItems: 'center', marginBottom: 8 }}>
          {art}
          <Txt w="b" size={25} center style={{ marginTop: 14 }} accessibilityRole="header">{title}</Txt>
          <Txt color="m" center style={{ maxWidth: 320 }}>{body}</Txt>
        </View>
        {order && <Receipt order={order} />}
        {(state === 'wait' || state === 'late' || state === 'done') && <PushAsk />}
        {state === 'fail' && <Note icon={CircleAlert}>لو انخصم منك المبلغ، ما تدفعش مرة ثانية. نقعدو نتأكدو من الدفعة يوم كامل، وتلقاها في «طلباتي».</Note>}
        {error ? <Note icon={CircleAlert} alert>{error}</Note> : null}
      </ScrollView>
      <View style={{ paddingHorizontal: side, paddingBottom: bottom + 14, gap: 10 }}>
        {state === 'fail' && order && (error ? <Link href={`/card/${order.items[0]!.productSlug}`} replace asChild><Btn big text="افتح البطاقة" /></Link> : <Btn big text="جرّب مرة ثانية" onPress={retry} />)}
        {(state === 'fail' || state === 'review') && supportUrl && <Btn big kind="line" text="تواصل معانا" onPress={() => { void Linking.openURL(supportUrl!); }} />}
        {(state === 'wait' || state === 'late') && <Btn big kind={state === 'wait' ? 'line' : 'main'} text="تأكد توّا" disabled={busy} onPress={ask} />}
        {(state === 'late' || state === 'lost') && <Link href="/account" replace asChild><Btn big kind="line" text="طلباتي" /></Link>}
        {state === 'done' && <Btn big text="شوف بطاقتك" onPress={() => router.replace(`/order/${orderId.current}`)} />}
      </View>
      <Opening on={going} />
    </View>
  );
}
