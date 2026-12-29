import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { BellRing } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { pushTarget } from '@/lib/format';
import { askPush, type PushState, pushState } from '@/lib/push';
import { useT } from '@/theme';
import { Btn, Txt } from './ui';

/** Our own question first. The phone's question can be shown once, so we only spend it on a yes. */
export function PushAsk() {
  const { c } = useT();
  const [state, setState] = useState<PushState>('none');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void pushState().then(setState); }, []);
  if (state !== 'ask') return null;
  return (
    <View style={{ padding: 16, borderRadius: 20, borderWidth: 1, borderColor: c.l, backgroundColor: c.p, gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <BellRing size={24} color={c.ol} />
        <View style={{ flex: 1 }}>
          <Txt w="s" size={17}>تبي ننبهوك لما تجهز بطاقتك؟</Txt>
          <Txt size={14} color="m">يوصلك تنبيه على تليفونك أول ما الكود يجهز.</Txt>
        </View>
      </View>
      <Btn kind="line" text="فعّل التنبيهات" disabled={busy} onPress={async () => { setBusy(true); setState(await askPush()); setBusy(false); }} />
    </View>
  );
}

/** Opens the right screen when the customer taps a notification, also when that tap started the app. Not for the browser build. */
export function PushTaps() {
  const router = useRouter();
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!last || last.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const to = pushTarget(last.notification.request.content.data);
    Notifications.clearLastNotificationResponse();
    if (to) router.push(to);
  }, [last, router]);
  return null;
}
