import 'server-only';
import type { LookView, PaymentMethodsView, ProductDetail, ProductView } from '@leptis/contracts';
import { connection } from 'next/server';
import { cache } from 'react';
import { type Season, season } from './format';

const api = process.env.API_URL ?? 'http://127.0.0.1:4000';

async function get<T>(path: string): Promise<T | null> {
  await connection(); // never at build time, when the API is not there
  const res = await fetch(`${api}${path}`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`api ${path} ${res.status}`);
  return res.json() as Promise<T>;
}

/**
 * Shares one answer between visitors for 15 seconds, and never longer.
 * Next's own cache is not used for prices: after a quiet hour it would show the first visitor the price from an hour ago.
 */
const KEEP_MS = 15_000;
let shelf: { at: number; list: Promise<ProductView[]> } | null = null;
export function products(): Promise<ProductView[]> {
  if (!shelf || Date.now() - shelf.at > KEEP_MS) {
    const mine = { at: Date.now(), list: get<ProductView[]>('/v1/products').then(l => l ?? []) };
    shelf = mine;
    mine.list.catch(() => { if (shelf === mine) shelf = null; });
  }
  return shelf.list;
}
/** Always the price of this moment, because the customer decides here. */
export const product = cache((slug: string) => get<ProductDetail>(`/v1/products/${encodeURIComponent(slug)}`));
/** The look chosen in the staff panel. Decoration must never stop the page, so any problem falls back to the date. */
export async function look(): Promise<Season> {
  if (process.env.SEASON !== undefined) return season();
  const chosen = await get<LookView>('/v1/look').then(l => l?.season ?? null, () => 'auto' as const);
  return chosen === 'auto' ? season() : chosen;
}
export const paymentMethods = async (): Promise<PaymentMethodsView> => (await get<PaymentMethodsView>('/v1/payment-methods'))!;
