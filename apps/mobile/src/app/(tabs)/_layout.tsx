import { TabList, Tabs, TabSlot, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { LayoutGrid, type LucideIcon, ShoppingCart, Store, UserRound } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from '@/components/ui';
import { RAIL, useScreen } from '@/lib/screen';
import { useShop } from '@/lib/shop';
import { EASE, useT } from '@/theme';

function Tab({ icon: Icon, text, badge, side, isFocused, ref: _ref, ...rest }: TabTriggerSlotProps & { icon: LucideIcon; text: string; badge?: number; side?: boolean }) {
  const { c } = useT();
  const tone = isFocused ? c.ol : c.m;
  return (
    <Pressable {...rest} accessibilityRole="tab" accessibilityState={{ selected: Boolean(isFocused) }} accessibilityLabel={badge ? `${text}، فيها ${badge}` : text} style={[{ height: 62, alignItems: 'center', justifyContent: 'center', gap: 1 }, side ? { height: 74 } : { flex: 1 }]}>
      <View>
        <Icon size={23} color={tone} />
        {badge ? (
          // The number pops once each time it changes.
          <Animated.View key={badge} style={{ position: 'absolute', top: -7, right: -13, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, backgroundColor: c.o, alignItems: 'center', justifyContent: 'center', animationName: { from: { transform: [{ scale: 0.6 }] }, to: { transform: [{ scale: 1 }] } }, animationDuration: '220ms', animationTimingFunction: EASE }}>
            <Txt w="b" size={12} color="oi" style={{ lineHeight: 16 }}>{badge}</Txt>
          </Animated.View>
        ) : null}
      </View>
      <Txt w={isFocused ? 's' : 'm'} size={12} color={tone} style={{ lineHeight: 18 }}>{text}</Txt>
    </Pressable>
  );
}

/** Tabs are peers, so switching between them does not slide. */
export default function Layout() {
  const { c } = useT();
  const { count } = useShop();
  const { top, bottom } = useSafeAreaInsets();
  const { wide } = useScreen();
  // On a tablet the tabs stand at the side, where the thumb is. The list comes first so it sits at the start edge.
  const list = (
    <TabList key="list" style={wide
      ? { flexDirection: 'column', justifyContent: 'flex-start', width: RAIL, paddingTop: top + 14, gap: 4, backgroundColor: c.p, borderEndWidth: 1, borderEndColor: c.l }
      : { flexDirection: 'row', paddingBottom: bottom, backgroundColor: c.p, borderTopWidth: 1, borderTopColor: c.l }}>
      <TabTrigger name="index" href="/" asChild><Tab side={wide} icon={Store} text="المتجر" /></TabTrigger>
      <TabTrigger name="cards" href="/cards" asChild><Tab side={wide} icon={LayoutGrid} text="الأقسام" /></TabTrigger>
      <TabTrigger name="cart" href="/cart" asChild><Tab side={wide} icon={ShoppingCart} text="السلة" badge={count} /></TabTrigger>
      <TabTrigger name="account" href="/account" asChild><Tab side={wide} icon={UserRound} text="حسابي" /></TabTrigger>
    </TabList>
  );
  // The page area takes the room that is left and never grows past it, however long the page is.
  const slot = <TabSlot key="slot" style={{ flex: 1, minWidth: 0, minHeight: 0 }} />;
  return <Tabs style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>{wide ? [list, slot] : [slot, list]}</Tabs>;
}
