import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bar, Txt } from '@/components/ui';
import { COLUMN, useScreen } from '@/lib/screen';
import { useT } from '@/theme';

const parts = [
  ['المنطقة', 'كل بطاقة تخدم على حساب من نفس المنطقة المكتوبة عليها. تأكد من منطقة حسابك قبل الدفع، لأن البطاقة ما تتبدّلش بعد ما ينكشف الكود.'],
  ['السعر', 'السعر النهائي مكتوب بالدينار قبل ما تدفع، ومعاه رسوم الدفع. يقعد ثابت 10 دقائق من وقت تبدا الدفع.'],
  ['التوصيل', 'الكود يظهر في صفحة طلبك بعد ما يتأكد الدفع. لو تأخر المورّد، يقعد الطلب «قيد التنفيذ» ونبعثولك رسالة أول ما يجهز.'],
  ['لو ما قدرناش نوفرو البطاقة', 'ترجع لك فلوسها كاملة. تختار إنت: لرصيدك في ليبتس كارد توّا، ولا لنفس طريقة الدفع.'],
  ['لو الكود ما خدمش', 'تواصل معانا من صفحة الطلب. نراجعو الكود مع المورّد، ولو طلع فيه مشكلة نبدلوه ولا نرجعولك فلوسه.'],
  ['بعد ما ينكشف الكود', 'الكود المكشوف ما يترجعش إلا لو طلع ما يخدمش، لأنه يتستعمل مرة وحدة.'],
] as const;

export default function Terms() {
  const { c } = useT();
  const bottom = useSafeAreaInsets().bottom;
  const side = useScreen().side(COLUMN);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Bar title="الشروط والاسترجاع" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: side, paddingBottom: bottom + 24, gap: 18 }}>
        {parts.map(([t, b]) => <View key={t}><Txt w="b" size={19} accessibilityRole="header">{t}</Txt><Txt color="m">{b}</Txt></View>)}
      </ScrollView>
    </View>
  );
}
