import { Link, useRouter } from 'expo-router';
import { ShoppingCart, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { usePanGesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { LinearTransition, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Btn, CardImg, Empty, IconBtn, Press, Qty, Sum, ThemeBtn, thud, Txt, Wait, Where } from '@/components/ui';
import { message } from '@/lib/api';
import { face, lyd } from '@/lib/format';
import { COLUMN, useScreen } from '@/lib/screen';
import { useShop } from '@/lib/shop';
import { useT } from '@/theme';
import type { CartView } from '@leptis/contracts';

type Item = CartView['items'][number];

/** One card in the cart. Dragging it far enough sideways, or flicking it, deletes it. */
function Row({ i, set }: { i: Item; set: (n: number) => void }) {
  const { c } = useT();
  const still = useReducedMotion();
  const x = useSharedValue(0);
  const remove = () => { thud(); set(0); };
  const pan = usePanGesture({
    activeOffsetX: [-14, 14], failOffsetY: [-12, 12],
    onUpdate: e => { x.set(e.translationX); },
    onDeactivate: e => {
      // A flick is enough, and so is a slow drag past a third of the row.
      if (Math.abs(e.translationX) > 130 || Math.abs(e.velocityX) > 900) {
        x.set(withTiming(Math.sign(e.translationX || e.velocityX) * 500, { duration: 180 }));
        scheduleOnRN(remove);
      } else x.set(withSpring(0, { duration: 400, dampingRatio: 0.8, velocity: e.velocityX }));
    },
  });
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }], opacity: 1 - Math.min(0.6, Math.abs(x.get()) / 400) }));
  return (
    <Animated.View layout={still ? undefined : LinearTransition.duration(240)}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ padding: 14, borderRadius: 20, borderWidth: 1, borderColor: c.l, backgroundColor: c.p, gap: 12 }, slide]}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Link href={`/card/${i.slug}`} asChild><Press accessibilityRole="link" accessibilityLabel={`افتح ${i.name}`}><CardImg k={i.imageKey} width={96} radius={9} /></Press></Link>
            <View style={{ flex: 1 }}>
              <Txt w="s" numberOfLines={1}>{i.name}</Txt>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Txt size={15} color="m">{face(i.faceMinor, i.currency)}</Txt><Where code={i.region} /></View>
              {i.unitMinor === null ? <Txt w="s" size={14} color="ol">كمّلت، احذفها باش تكمّل</Txt> : <Txt w="b">{lyd(i.unitMinor * i.quantity)} د.ل</Txt>}
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Qty value={i.quantity} set={set} />
            <IconBtn icon={Trash2} color="m" size={20} label={`احذف ${i.name}`} onPress={remove} />
          </View>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

export default function Cart() {
  const { c } = useT();
  const router = useRouter();
  const top = useSafeAreaInsets().top;
  const { cart, setItem } = useShop();
  const side = useScreen(true).side(COLUMN);
  const [error, setError] = useState('');
  const set = (i: Item, n: number) => { setError(''); setItem(i.variantId, i.faceMinor, n).catch(e => setError(message(e))); };
  const gone = cart?.items.some(i => i.unitMinor === null) ?? false;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: top + 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 54, paddingHorizontal: side }}>
        <Txt w="s" size={21} accessibilityRole="header">السلة</Txt><View style={{ marginEnd: -10 }}><ThemeBtn /></View>
      </View>
      {!cart ? <Wait /> : cart.items.length === 0 ? (
        <Empty icon={ShoppingCart} title="سلتك فاضية"><Link href="/cards" asChild><Btn text="تسوّق البطاقات" /></Link></Empty>
      ) : (
        <>
          <ScrollView contentContainerStyle={{ padding: 16, paddingHorizontal: side, gap: 12 }}>
            {cart.items.map(i => <Row key={i.variantId + i.faceMinor} i={i} set={n => set(i, n)} />)}
          </ScrollView>
          <View style={{ padding: 16, paddingHorizontal: side, gap: 12, backgroundColor: c.p, borderTopWidth: 1, borderTopColor: c.l }}>
            {error ? <Txt color="ol" accessibilityRole="alert">{error}</Txt> : null}
            <Sum label="الإجمالي" minor={cart.totalMinor} />
            <Btn big text={gone ? 'احذف البطاقة اللي كمّلت' : 'كمّل الدفع'} disabled={gone} onPress={() => router.push('/checkout')} />
          </View>
        </>
      )}
    </View>
  );
}
