import type { CartView, LookView, ProductView } from '@leptis/contracts';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, keepToken } from './api';
import { type Season, season as byDate } from './format';
import { forgetPush, syncPush } from './push';

interface Shop {
  cart: CartView | null;
  count: number;
  /** null until the server has answered. */
  verified: boolean | null;
  /** null until the first answer. */
  products: ProductView[] | null;
  season: Season;
  /** Opens a session if this phone has none. Call it before anything that belongs to a customer. */
  open(): Promise<void>;
  setItem(variantId: string, faceMinor: number, quantity: number): Promise<void>;
  reload(): Promise<void>;
  loadProducts(): Promise<void>;
  signedIn(token: string): Promise<void>;
  signOut(): Promise<void>;
}
const Ctx = createContext<Shop | null>(null);
export const useShop = (): Shop => useContext(Ctx)!;

export function ShopProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartView | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [products, setProducts] = useState<ProductView[] | null>(null);
  const [season, setSeason] = useState<Season>(null);
  const opening = useRef<Promise<void> | null>(null);

  const reload = useCallback(async () => setCart(await api<CartView>('GET', '/cart')), []);
  const loadProducts = useCallback(async () => setProducts(await api<ProductView[]>('GET', '/products')), []);
  const open = useCallback(() => {
    opening.current ??= api<{ verified: boolean; token?: string }>('POST', '/session').then(
      async s => { if (s.token) await keepToken(s.token); setVerified(s.verified); void syncPush(); },
      e => { opening.current = null; throw e; },
    );
    return opening.current;
  }, []);
  const setItem = useCallback(async (variantId: string, faceMinor: number, quantity: number) => {
    await open();
    setCart(await api<CartView>('PUT', '/cart/items', { variantId, faceMinor, quantity }));
  }, [open]);
  const signedIn = useCallback(async (token: string) => { await keepToken(token); setVerified(true); void syncPush(); await reload().catch(() => {}); }, [reload]);
  const signOut = useCallback(async () => {
    await forgetPush();
    await api('POST', '/session/end').catch(() => {});
    await keepToken(null);
    opening.current = null;
    setVerified(false);
    setCart({ items: [], totalMinor: 0 });
  }, []);

  useEffect(() => {
    // A returning customer keeps the session. A new one gets it at the first step that needs it.
    open().then(reload).catch(() => {});
    // The look is only decoration. Any problem falls back to the date.
    api<LookView>('GET', '/look').then(l => l.season, () => 'auto' as const).then(s => setSeason(s === 'auto' ? byDate() : s));
  }, [open, reload]);

  const value = useMemo(() => ({
    cart, verified, products, season, open, setItem, reload, loadProducts, signedIn, signOut, count: cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0,
  }), [cart, verified, products, season, open, setItem, reload, loadProducts, signedIn, signOut]);
  return <Ctx value={value}>{children}</Ctx>;
}
