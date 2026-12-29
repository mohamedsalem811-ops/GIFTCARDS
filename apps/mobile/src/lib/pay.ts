import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform } from 'react-native';
import { api } from './api';

/**
 * Opens the payment page for an order and returns the payment to watch.
 * The page opens in the phone's own browser tab, over the app. The app checks the payment itself, however the customer comes back.
 */
export async function startPayment(orderId: string, show: (paymentId: string) => void, toolbar: string): Promise<'PAID' | 'OPENED'> {
  const r = await api<{ state: 'REDIRECT'; url: string; paymentId: string } | { state: 'PAID' }>('POST', `/orders/${orderId}/payments`, { method: 'EZONE' });
  if (r.state === 'PAID') return 'PAID';
  show(r.paymentId);
  if (Platform.OS === 'web') location.assign(r.url);
  else {
    // On iPhone the payment page is a sheet inside the app, so the link back to the app has to close it.
    const back = Platform.OS === 'ios' ? Linking.addEventListener('url', closePaymentPage) : null;
    await WebBrowser.openBrowserAsync(r.url, { toolbarColor: toolbar, controlsColor: '#FF6B35', showTitle: true }).catch(() => {});
    back?.remove();
  }
  return 'OPENED';
}

/** iPhone only: Android's payment page is a separate window that the customer leaves by themselves. */
export function closePaymentPage(): void {
  if (Platform.OS === 'ios') void Promise.resolve().then(() => WebBrowser.dismissBrowser()).catch(() => {});
}
