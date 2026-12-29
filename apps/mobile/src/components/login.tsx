import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { api, ApiFail, message } from '@/lib/api';
import { digits } from '@/lib/format';
import { useShop } from '@/lib/shop';
import { font, useT } from '@/theme';
import { Btn, Press, Txt } from './ui';

export function Field({ label, error, ...input }: React.ComponentProps<typeof TextInput> & { label: string; error?: string }) {
  const { c } = useT();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt w="m" size={15}>{label}</Txt>
      <TextInput accessibilityLabel={label} placeholderTextColor={c.m} {...input} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        style={[{ minHeight: 54, paddingHorizontal: 16, borderRadius: 14, borderWidth: error || focus ? 2 : 1, borderColor: error ? c.ol : focus ? c.o : c.ib, backgroundColor: c.in, color: c.t, fontFamily: font.r, fontSize: 17, textAlign: 'right' }, input.style]} />
      {error ? <Txt size={14} color="ol" accessibilityRole="alert">{error}</Txt> : null}
    </View>
  );
}

/** Sign in with a code sent to the phone. What this phone bought as a guest moves to the account. */
export function Login({ done, note }: { done?: () => void; note?: string }) {
  const { open, signedIn } = useShop();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async () => {
    setBusy(true); setError('');
    try {
      if (!sent) { await api('POST', '/session/code', { phone }); setSent(true); } else {
        await open();
        const r = await api<{ token: string }>('POST', '/session/verify', { phone, code: digits(code).trim() });
        await signedIn(r.token);
        done?.();
      }
    } catch (e) {
      setError(e instanceof ApiFail && e.code === 'INVALID' ? (sent ? 'الرمز 6 أرقام.' : 'اكتب رقم ليبي صحيح، مثلاً 0912345678.') : message(e));
    }
    setBusy(false);
  };
  return (
    <View style={{ gap: 14 }}>
      {note && <Txt color="m">{note}</Txt>}
      {sent
        ? <Field key="code" label={`الرمز اللي وصلك على ${phone}`} value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={6} autoFocus error={error} onSubmitEditing={send} />
        : <Field key="phone" label="رقم التليفون" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" placeholder="09X XXXXXXX" maxLength={40} error={error} onSubmitEditing={send} />}
      <Btn big text={sent ? 'ادخل' : 'ابعثلي الرمز'} disabled={busy} onPress={send} />
      {sent && <Press accessibilityRole="button" onPress={() => { setSent(false); setCode(''); setError(''); }} style={{ padding: 10 }}><Txt w="s" color="ol" center>بدّل الرقم ولا اطلب رمز جديد</Txt></Press>}
    </View>
  );
}
