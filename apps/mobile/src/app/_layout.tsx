import { IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold, useFonts } from '@expo-google-fonts/ibm-plex-sans-arabic';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { I18nManager, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PushTaps } from '@/components/push';
import { ShopProvider } from '@/lib/shop';
import { holdPhonesUpright } from '@/lib/turn';
import { ThemeProvider, useT } from '@/theme';

void SplashScreen.preventAutoHideAsync().catch(() => {});
// The app is Arabic only. `left` and `right` keep their plain meaning, and `start` and `end` follow the language.
I18nManager.swapLeftAndRightInRTL?.(false);
if (Platform.OS === 'web' && typeof document !== 'undefined') { document.documentElement.dir = 'rtl'; document.documentElement.lang = 'ar'; }

function Pages() {
  const { c, dark } = useT();
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {Platform.OS !== 'web' && <PushTaps />}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Screen name="(tabs)" />
        {/* The link back from the payment page lands on the screen that is already open. */}
        <Stack.Screen name="pay/[id]" dangerouslySingular options={{ gestureEnabled: false }} />
      </Stack>
    </>
  );
}

holdPhonesUpright();

export default function Root() {
  const [ready, failed] = useFonts({ IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold });
  useEffect(() => { if (ready || failed) void SplashScreen.hideAsync().catch(() => {}); }, [ready, failed]);
  if (!ready && !failed) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <ThemeProvider><ShopProvider><Pages /></ShopProvider></ThemeProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
