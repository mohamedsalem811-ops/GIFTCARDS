import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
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
  else await WebBrowser.openBrowserAsync(r.url, { toolbarColor: toolbar, showTitle: true }).catch(() => {});
  return 'OPENED';
}
