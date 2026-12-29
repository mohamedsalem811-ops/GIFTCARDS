import { Link } from 'expo-router';
import { SearchX } from 'lucide-react-native';
import { View } from 'react-native';
import { Bar, Btn, Empty } from '@/components/ui';
import { useT } from '@/theme';

export default function NotFound() {
  const { c } = useT();
  return <View style={{ flex: 1, backgroundColor: c.bg }}><Bar title="ليبتس كارد" /><Empty icon={SearchX} title="الصفحة هذي مش موجودة"><Link href="/" replace asChild><Btn text="المتجر" /></Link></Empty></View>;
}
