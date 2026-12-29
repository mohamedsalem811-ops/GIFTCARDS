import { useLocalSearchParams } from 'expo-router';
import { Clapperboard, Gamepad2, Globe, LayoutGrid, type LucideIcon, SearchX, Smartphone, WifiOff } from 'lucide-react-native';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Search } from '@/components/search';
import { Btn, Empty, Press, ThemeBtn, Tile, Txt, Wait } from '@/components/ui';
import { message, site } from '@/lib/api';
import { plain, region } from '@/lib/format';
import { BROWSE, useScreen } from '@/lib/screen';
import { useShop } from '@/lib/shop';
import { useT } from '@/theme';

const categories: [string, LucideIcon, string][] = [['', LayoutGrid, 'كل البطاقات'], ['games', Gamepad2, 'ألعاب'], ['apps', Smartphone, 'تطبيقات'], ['media', Clapperboard, 'أفلام وموسيقى']];

function Pick({ on, onPress, children }: { on: boolean; onPress: () => void; children: ReactNode }) {
  const { c } = useT();
  return (
    <Press onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ height: 46, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 15, borderRadius: 13, borderWidth: on ? 2 : 1, borderColor: on ? c.o : c.l, backgroundColor: on ? c.sel : c.p }}>
      {children}
    </Press>
  );
}

export default function Store() {
  const { c } = useT();
  const top = useSafeAreaInsets().top;
  const { products, loadProducts } = useShop();
  const params = useLocalSearchParams<{ c?: string; q?: string }>();
  const [cat, setCat] = useState(''), [place, setPlace] = useState(''), [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [pulling, setPulling] = useState(false);
  // The home page opens the store on a section or a search.
  useEffect(() => { if (params.c !== undefined) setCat(params.c); }, [params.c]);
  useEffect(() => { if (params.q !== undefined) setQ(params.q); }, [params.q]);
  const load = useCallback(() => loadProducts().then(() => setError(''), e => setError(message(e))), [loadProducts]);
  useEffect(() => { if (!products) void load(); }, [products, load]);
  const pull = async () => { setPulling(true); await load(); setPulling(false); };

  const places = useMemo(() => [...new Set((products ?? []).map(p => p.region))].filter(x => x !== 'GLOBAL'), [products]);
  const hits = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    return (products ?? []).filter(p => (!cat || p.category === cat) && (!place || p.region === place || p.region === 'GLOBAL') && words.every(w => plain(`${p.name} ${p.searchText}`).includes(w)));
  }, [products, cat, place, q]);
  const clear = () => { setCat(''); setPlace(''); setQ(''); };

  const screen = useScreen(true);
  const side = screen.side(BROWSE);
  const tiles = screen.grid(BROWSE, 168);
  const row = (children: ReactNode) => <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>;
  const head = (
    <View style={{ gap: 12, paddingBottom: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 54 }}>
        <Txt w="s" size={21} accessibilityRole="header">كل البطاقات</Txt><View style={{ marginEnd: -10 }}><ThemeBtn /></View>
      </View>
      <Search value={q} onChange={setQ} />
      {row(categories.map(([k, Icon, text]) => <Pick key={k} on={cat === k} onPress={() => setCat(k)}><Icon size={19} color={c.t} /><Txt w="m">{text}</Txt></Pick>))}
      {places.length > 1 && row(
        <>
          <Pick on={!place} onPress={() => setPlace('')}><Globe size={19} color={c.t} /><Txt w="m">كل المناطق</Txt></Pick>
          {places.map(k => <Pick key={k} on={place === k} onPress={() => setPlace(k)}>{region(k).flag && <Image source={{ uri: site(`/flags/${region(k).flag}.svg`) }} style={{ width: 20, height: 20, borderRadius: 10 }} />}<Txt w="m">{region(k).name}</Txt></Pick>)}
        </>,
      )}
      {products && <Txt color="m" size={15} accessibilityLiveRegion="polite">عدد البطاقات: {hits.length}</Txt>}
    </View>
  );
  return (
    <FlatList
      style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ paddingTop: top + 6, paddingHorizontal: side, paddingBottom: 30 }}
      // The list has to be made again when the number of columns changes, for example when a tablet is turned.
      key={tiles.n} data={hits} numColumns={tiles.n} keyExtractor={p => p.id} keyboardShouldPersistTaps="handled" ListHeaderComponent={head}
      columnWrapperStyle={{ gap: tiles.gap }}
      renderItem={({ item }) => <View style={{ width: tiles.w, marginBottom: 18 }}><Tile p={item} /></View>}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={pull} tintColor={c.o} colors={[c.o]} />}
      ListEmptyComponent={products === null
        ? (error ? <Empty icon={WifiOff} title="ما قدرناش نفتحو المتجر" text={error}><Btn text="جرّب مرة ثانية" onPress={load} /></Empty> : <Wait />)
        : <Empty icon={SearchX} title="ما لقيناش بطاقة بالوصف هذا" text="جرّب اسم ثاني، ولا امسح التصفية."><Btn kind="inv" text="امسح التصفية" onPress={clear} /></Empty>}
    />
  );
}
