import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';

/** `ask`: we may still ask. `off`: the customer said no, and only the phone's settings can change it. `none`: this build or phone cannot receive them. */
export type PushState = 'on' | 'ask' | 'off' | 'none';

/** Set when the app is linked to its Expo project, before the first store build. Until then the app simply never asks. */
const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
// Expo Go, the preview app, cannot receive this app's notifications, so the app does not ask there.
const preview = Constants.executionEnvironment === 'storeClient';
const able = Platform.OS !== 'web' && Device.isDevice && Boolean(projectId) && !preview;

if (Platform.OS !== 'web') {
  // The app is open: still show it, the customer may be on another screen.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

let given: string | null = null;

export async function pushState(): Promise<PushState> {
  if (!able) return 'none';
  try {
    const p = await Notifications.getPermissionsAsync();
    return p.granted ? 'on' : p.canAskAgain ? 'ask' : 'off';
  } catch { return 'none'; }
}

/** Gives the server this phone's address. Safe to call often: it does nothing unless the customer has said yes. */
export async function syncPush(): Promise<void> {
  if ((await pushState()) !== 'on') return;
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api('POST', '/push/devices', { token: data });
    given = data;
  } catch { /* next start tries again */ }
}

/** Shows the phone's own question. Android wants the channel to exist first. */
export async function askPush(): Promise<PushState> {
  if (!able) return 'none';
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('orders', { name: 'طلباتك وبطاقاتك', importance: Notifications.AndroidImportance.HIGH, lightColor: '#FF6B35' });
    }
    await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
  } catch { return 'none'; }
  await syncPush();
  return pushState();
}

/** Before signing out, so the next person on this phone does not get this account's news. */
export async function forgetPush(): Promise<void> {
  if (!given) return;
  await api('POST', '/push/devices/remove', { token: given }).catch(() => {});
  given = null;
}
