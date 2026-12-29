import { Search as Icon } from 'lucide-react-native';
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { font, useT } from '@/theme';

export function Search({ value, onChange, onSubmit }: { value: string; onChange: (q: string) => void; onSubmit?: () => void }) {
  const { c } = useT();
  const [focus, setFocus] = useState(false);
  return (
    <View accessibilityRole="search" style={{ height: 50, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: focus ? c.o : c.l, backgroundColor: c.p }}>
      <TextInput value={value} onChangeText={onChange} onSubmitEditing={onSubmit} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} returnKeyType="search" maxLength={60} autoCorrect={false}
        placeholder="دوّر على بطاقة، لعبة ولا تطبيق" placeholderTextColor={c.m} accessibilityLabel="دوّر على بطاقة"
        style={{ flex: 1, minWidth: 0, height: 48, padding: 0, color: c.t, fontFamily: font.r, fontSize: 16, textAlign: 'right' }} />
      <View><Icon size={20} color={c.m} /></View>
    </View>
  );
}
