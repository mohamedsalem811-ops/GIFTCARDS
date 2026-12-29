import type { BalanceView } from '@leptis/contracts';
import { Link, useRouter } from 'expo-router';
import { CircleAlert, CircleCheck } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Field } from '@/components/login';
import { Bar, Btn, Empty, Note, Txt, Wait } from '@/components/ui';
import { api, ApiFail, message } from '@/lib/api';
import { digits, lyd } from '@/lib/format';
import { useShop } from '@/lib/shop';
import { COLUMN, useScreen } from '@/lib/screen';
import { useT } from '@/theme';

const lost = [
  'رقمك ينحذف من عندنا، وما عادش تقدر تدخل للحساب هذا.',
  'طلباتك وبطاقاتك وأكوادها ما عادش تقدر تفتحها. انسخ أي كود تحتاجه قبل.',
  'سجلات الطلبات والدفع نحتفظو بيها للمحاسبة، من غير حساب مربوط بيها.',
];

/** Both app stores ask for this inside the app. A code to the account's own number confirms it. */
export default function DeleteAccount() {
  const { c } = useT();
  const router = useRouter();
  const bottom = useSafeAreaInsets().bottom;
  const side = useScreen().side(COLUMN);
  const { verified, signOut } = useShop();
  const [balance, setBalance] = useState<number | null>(null);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [gone, setGone] = useState(false);

  useEffect(() => { if (verified) api<BalanceView>('GET', '/balance').then(b => setBalance(b.minor), e => setError(message(e))); }, [verified]);

  const go = async () => {
    setBusy(true); setError('');
    try {
      if (!sent) {
        setBalance((await api<{ balanceMinor: number }>('POST', '/account/delete/code')).balanceMinor);
        setSent(true);
      } else {
        await api('POST', '/account/delete', { code: digits(code).trim(), balanceMinor: balance });
        setGone(true);
        await signOut();
      }
    } catch (e) {
      if (e instanceof ApiFail && e.code === 'BALANCE_CHANGED') { setBalance((e.details as { balanceMinor: number }).balanceMinor); setSent(false); setCode(''); }
      setError(e instanceof ApiFail && e.code === 'INVALID' ? 'الرمز 6 أرقام.' : message(e));
    }
    setBusy(false);
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Bar title="حذف الحساب" back={gone ? () => router.replace('/') : undefined} />
      {gone ? (
        <Empty icon={CircleCheck} title="انحذف حسابك" text="تقدر تشري كزائر، ولا تفتح حساب جديد بنفس الرقم في أي وقت."><Link href="/" replace asChild><Btn text="المتجر" /></Link></Empty>
      ) : verified === false ? (
        <Empty icon={CircleAlert} title="ما عندكش حساب مفتوح" text="ادخل برقمك من «حسابي» الأول."><Link href="/account" replace asChild><Btn text="حسابي" /></Link></Empty>
      ) : balance === null && !error ? <Wait /> : (
        <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: side, paddingBottom: bottom + 24, gap: 14 }}>
          <Txt w="b" size={22} accessibilityRole="header">قبل ما تحذف حسابك</Txt>
          <View style={{ gap: 10 }}>
            {lost.map(t => <View key={t} style={{ flexDirection: 'row', gap: 10 }}><Txt color="m">•</Txt><Txt style={{ flex: 1 }}>{t}</Txt></View>)}
          </View>
          {balance ? <Note icon={CircleAlert} alert>رصيدك {lyd(balance)} د.ل يضيع مع الحساب وما يرجعش. لو تبي تستعمله، اشري بيه بطاقة قبل.</Note> : null}
          <Txt color="m">الحذف نهائي وما يترجعش.</Txt>
          {sent && <Field label="رمز التأكيد اللي وصلك في رسالة" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={6} autoFocus onSubmitEditing={go} />}
          {error ? <Note icon={CircleAlert} alert>{error}</Note> : null}
          <Btn big kind="inv" text={sent ? 'احذف حسابي نهائياً' : 'ابعثلي رمز التأكيد'} disabled={busy || balance === null} onPress={go} />
          <Btn kind="line" text="لا، خلّي حسابي" onPress={() => router.back()} />
        </KeyboardAwareScrollView>
      )}
    </View>
  );
}
