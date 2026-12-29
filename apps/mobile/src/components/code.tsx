import type { CardView } from '@leptis/contracts';
import * as Clipboard from 'expo-clipboard';
import { Clock, Copy, Eye, Undo2 } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { api, message } from '@/lib/api';
import { face, region } from '@/lib/format';
import { BOTH, useT } from '@/theme';
import { Btn, CardImg, thud, Txt, Where } from './ui';

const labels: Record<string, string> = { code: 'الكود', pin: 'الرقم السري', serial: 'الرقم التسلسلي' };

/** One card. The code is asked for only when the customer opens it, and is never saved on the phone. */
export function Code({ orderId, item }: { orderId: string; item: CardView }) {
  const { c } = useT();
  const still = useReducedMotion();
  const [secret, setSecret] = useState<Record<string, string> | null>(null);
  const [state, setState] = useState<'' | 'busy' | 'copied'>('');
  const [error, setError] = useState('');
  const main = secret ? (secret.code ?? Object.values(secret)[0] ?? '') : '';
  const extra = Object.entries(secret ?? {}).filter(([, v]) => v !== main);
  const act = async () => {
    setError('');
    if (secret) {
      try { await Clipboard.setStringAsync(main); setState('copied'); thud(); } catch { setError('ما قدرناش ننسخوه. اضغط على الكود مطوّلاً وانسخه.'); }
      return;
    }
    setState('busy');
    // The card turns only after the server has given the code.
    try { setSecret(await api<Record<string, string>>('POST', `/orders/${orderId}/items/${item.id}/reveal`)); thud(); } catch (e) { setError(message(e)); }
    setState('');
  };
  const place = region(item.region);
  const side = (turn: number) => ({
    backfaceVisibility: 'hidden' as const, transitionProperty: 'transform' as const, transitionDuration: still ? '0ms' : '600ms', transitionTimingFunction: BOTH,
    transform: [{ perspective: 1100 }, { rotateY: `${turn}deg` }],
  });
  return (
    <View style={{ padding: 18, borderRadius: 22, borderWidth: 1, borderColor: c.l, backgroundColor: c.p }}>
      <View style={{ width: '100%', maxWidth: 310, alignSelf: 'center', marginBottom: 16 }}>
        <Animated.View style={side(secret ? 180 : 0)}><CardImg k={item.imageKey} name={item.name} width="100%" radius={18} /></Animated.View>
        <Animated.View accessibilityElementsHidden={!secret} importantForAccessibility={secret ? 'yes' : 'no-hide-descendants'}
          style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, padding: 18, borderRadius: 18, backgroundColor: c.o, justifyContent: 'space-between' }, side(secret ? 360 : 180)]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Txt w="b" color="oi">{item.name}</Txt><Txt w="m" color="oi">{face(item.faceMinor, item.currency)}</Txt></View>
          <Txt w="b" size={22} color="oi" center selectable ltr style={{ lineHeight: 30 }}>{main}</Txt>
          <Txt size={14} color="oi">{place.account ? `حساب ${place.account} بس` : 'أي منطقة'}</Txt>
        </Animated.View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <Txt w="b" size={18} style={{ flex: 1 }} numberOfLines={1}>بطاقة {item.name}</Txt>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Txt color="m" size={15}>{face(item.faceMinor, item.currency)}</Txt><Where code={item.region} size={17} /></View>
      </View>
      {item.status === 'DELIVERED' ? (
        <>
          {extra.map(([k, v]) => <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}><Txt color="m">{labels[k] ?? k}</Txt><Txt w="s" selectable ltr>{v}</Txt></View>)}
          <Btn big icon={secret ? Copy : Eye} text={!secret ? 'اكشف الكود' : state === 'copied' ? 'تم النسخ' : 'انسخ الكود'} disabled={state === 'busy'} onPress={act} />
        </>
      ) : item.status === 'REFUND_PENDING' || item.status === 'REFUNDED' ? (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><Undo2 size={19} color={c.m} /><Txt color="m" style={{ flex: 1 }}>{item.status === 'REFUNDED' ? 'رجعت فلوسها لرصيدك' : 'ما قدرناش نوفروها، وفلوسها ترجع لك'}</Txt></View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }} accessibilityLiveRegion="polite"><Clock size={19} color={c.ol} /><Txt w="s" color="ol">نجهزو فيها توّا…</Txt></View>
      )}
      {error ? <Txt size={14} color="ol" accessibilityRole="alert" style={{ marginTop: 10 }}>{error}</Txt> : null}
    </View>
  );
}
