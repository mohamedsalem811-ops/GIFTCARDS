import type { BalanceView, GiftView, OrderView } from '@leptis/contracts';
import { Link, useFocusEffect } from 'expo-router';
import { CircleAlert, CircleCheck, Clock, CreditCard, Gift, LogOut, type LucideIcon, ReceiptText, Ticket, Undo2, Wallet } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Code } from '@/components/code';
import { Login } from '@/components/login';
import { Btn, CardImg, Empty, Note, Press, ThemeBtn, Txt, Wait } from '@/components/ui';
import { api, message } from '@/lib/api';
import { day, face, lyd } from '@/lib/format';
import { useScreen } from '@/lib/screen';
import { useShop } from '@/lib/shop';
import { type ColorName, useT } from '@/theme';

const tabs: [Tab, LucideIcon, string][] = [['orders', ReceiptText, 'طلباتي'], ['cards', Ticket, 'بطاقاتي'], ['balance', Wallet, 'رصيدي']];
type Tab = 'orders' | 'cards' | 'balance';

function Status({ o }: { o: OrderView }) {
  const { c } = useT();
  const back = o.items.every(i => i.status === 'REFUNDED' || i.status === 'REFUND_PENDING');
  const [Icon, text, tone]: [LucideIcon, string, ColorName] = o.status === 'AWAITING_PAYMENT' || o.status === 'EXPIRED' ? [CreditCard, 'ما اندفعتش', 'm']
    : o.status === 'NEEDS_REVIEW' ? [CircleAlert, 'نراجعو فيها', 'ol'] : o.status === 'PROCESSING' ? [Clock, 'قيد التنفيذ', 'ol']
    : o.refund.chooseMinor > 0 ? [CircleAlert, 'اختار فلوسك', 'ol'] : back ? [Undo2, 'رجعت فلوسها', 'm'] : [CircleCheck, 'وصلت', 'gr'];
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Icon size={16} color={c[tone]} /><Txt w="m" size={14} color={tone}>{text}</Txt></View>;
}

export default function Account() {
  const { c } = useT();
  const top = useSafeAreaInsets().top;
  const { open, verified, signOut } = useShop();
  const [tab, setTab] = useState<Tab>('orders');
  const [orders, setOrders] = useState<OrderView[] | null>(null);
  const [gifts, setGifts] = useState<GiftView[]>([]);
  const [balance, setBalance] = useState<BalanceView | null>(null);
  const [error, setError] = useState('');
  const [pulling, setPulling] = useState(false);

  const load = useCallback(async () => {
    try {
      await open();
      const [o, g, b] = await Promise.all([api<OrderView[]>('GET', '/orders'), api<GiftView[]>('GET', '/gifts'), api<BalanceView>('GET', '/balance')]);
      setOrders(o); setGifts(g); setBalance(b); setError('');
    } catch (e) { setError(message(e)); }
  }, [open]);
  // Fresh every time the tab is opened, so a card bought a minute ago is there.
  useFocusEffect(useCallback(() => { void load(); }, [load, verified]));
  const pull = async () => { setPulling(true); await load(); setPulling(false); };
  const leave = async () => { await signOut(); setOrders(null); setGifts([]); setBalance(null); void load(); };

  const screen = useScreen(true);
  const side = screen.side(760);
  const tiles = screen.grid(760, 150);
  const cards = (orders ?? []).flatMap(o => o.items.filter(i => i.status === 'DELIVERED').map(i => ({ o, i })));
  const panel = { padding: 16, borderRadius: 22, borderWidth: 1, borderColor: c.l, backgroundColor: c.p } as const;
  return (
    <KeyboardAwareScrollView style={{ flex: 1, backgroundColor: c.bg }} bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: top + 6, paddingHorizontal: side, paddingBottom: 30 }}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={pull} tintColor={c.o} colors={[c.o]} />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 54 }}>
        <Txt w="s" size={21} accessibilityRole="header">حسابي</Txt><View style={{ marginEnd: -10 }}><ThemeBtn /></View>
      </View>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 8, marginTop: 6, marginBottom: 14 }}>
        {tabs.map(([k, Icon, text]) => (
          <View key={k} style={{ flex: 1 }}>
            <Press accessibilityRole="tab" accessibilityState={{ selected: tab === k }} onPress={() => setTab(k)} style={{ height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 13, borderWidth: tab === k ? 2 : 1, borderColor: tab === k ? c.o : c.l, backgroundColor: tab === k ? c.sel : c.p }}>
              <Icon size={19} color={c.t} /><Txt w="m" size={15}>{text}</Txt>
            </Press>
          </View>
        ))}
      </View>
      {error ? <Note icon={CircleAlert} alert style={{ marginBottom: 14 }}>{error} <Txt w="s" size={15} color="ol" onPress={load} accessibilityRole="button">جرّب</Txt></Note> : null}
      {verified === false && tab !== 'balance' && <Note icon={CircleAlert} style={{ marginBottom: 14 }}>تشوف في طلبات التليفون هذا بس. <Txt w="s" size={15} color="ol" onPress={() => setTab('balance')} accessibilityRole="button">ادخل برقمك</Txt> باش تلقاها من أي جهاز.</Note>}

      {tab === 'orders' && (orders === null ? (error ? null : <Wait />) : orders.length === 0 ? (
        <Empty icon={ReceiptText} title="ما عندكش طلبات"><Link href="/cards" asChild><Btn text="تسوّق البطاقات" /></Link></Empty>
      ) : (
        <View style={{ gap: 10 }}>
          {orders.map(o => {
            const i = o.items[0]!;
            return (
              <Link key={o.id} href={`/order/${o.id}`} asChild>
                <Press shrink={0.99} accessibilityRole="link" style={{ ...panel, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <CardImg k={i.imageKey} width={84} radius={8} />
                  <View style={{ flex: 1 }}>
                    <Txt w="s" numberOfLines={1}>{i.name} {face(i.faceMinor, i.currency)}</Txt>
                    <Txt size={13} color="m" numberOfLines={1}>{o.items.length > 1 ? `ومعاها ${o.items.length - 1}، ` : ''}{o.number}، {day(o.createdAt)}</Txt>
                    <Status o={o} />
                  </View>
                  <Txt w="b">{lyd(o.totalMinor)} د.ل</Txt>
                </Press>
              </Link>
            );
          })}
        </View>
      ))}

      {tab === 'cards' && (orders === null ? (error ? null : <Wait />) : (
        <View style={{ gap: 14 }}>
          {gifts.map(g => (
            <View key={g.orderId} style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Gift size={20} color={c.ol} /><Txt w="s">هدية من {g.from}</Txt></View>
              {g.message && <Txt color="m">«{g.message}»</Txt>}
              {g.items.map(i => <Code key={i.id} orderId={g.orderId} item={i} />)}
            </View>
          ))}
          {cards.length === 0 && gifts.length === 0 && <Empty icon={Ticket} title="ما عندكش بطاقات" text="أي بطاقة تشريها تلقاها هنا مع كودها." />}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 16, columnGap: tiles.gap }}>
            {cards.map(({ o, i }) => (
              <View key={i.id} style={{ width: tiles.w }}>
                <Link href={`/order/${o.id}`} asChild>
                  <Press accessibilityRole="link">
                    <CardImg k={i.imageKey} name={i.name} width="100%" radius={12} />
                    <Txt w="s" size={15} numberOfLines={1} style={{ marginTop: 8 }}>{i.name} {face(i.faceMinor, i.currency)}</Txt>
                    <Txt size={13} color="m">{i.opened ? 'انكشف الكود' : 'الكود ما انكشفش'}</Txt>
                  </Press>
                </Link>
              </View>
            ))}
          </View>
        </View>
      ))}

      {tab === 'balance' && (verified === false ? (
        <View style={panel}><Login note="ادخل برقمك. طلباتك من التليفون هذا تنتقل لحسابك، وتلقاها من أي جهاز." done={load} /></View>
      ) : balance ? (
        <>
          <View style={{ padding: 24, borderRadius: 24, backgroundColor: c.o }}>
            <Txt color="oi">رصيدك</Txt>
            <Txt w="b" size={40} color="oi" style={{ lineHeight: 54 }}>{lyd(balance.minor)} <Txt w="m" size={20} color="oi">د.ل</Txt></Txt>
            <Txt size={14} color="oi">تقدر تدفع بيه أي بطاقة.</Txt>
          </View>
          <View style={{ marginTop: 14 }}>
            {balance.moves.map(m => (
              <View key={m.at + m.minor} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.l }}>
                <View style={{ flex: 1 }}><Txt w="m">{m.kind === 'REFUND' ? 'رجوع فلوس' : 'شراء'}، طلب {m.order}</Txt><Txt size={13} color="m">{day(m.at)}</Txt></View>
                <Txt w="b" color={m.minor > 0 ? 'gr' : 't'}>{m.minor > 0 ? '+' : '−'}{lyd(Math.abs(m.minor))}</Txt>
              </View>
            ))}
          </View>
        </>
      ) : (error ? null : <Wait />))}
      {verified && <Btn kind="line" icon={LogOut} text="خروج" onPress={leave} style={{ marginTop: 24 }} />}
      {verified && <Link href="/delete-account" asChild><Press accessibilityRole="link" style={{ padding: 14 }}><Txt size={14} color="m" center style={{ textDecorationLine: 'underline' }}>احذف حسابي</Txt></Press></Link>}
    </KeyboardAwareScrollView>
  );
}
