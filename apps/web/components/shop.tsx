'use client';
import type { CartView } from '@leptis/contracts';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';

interface Shop {
  cart: CartView | null;
  count: number;
  /** null until the server has answered. */
  verified: boolean | null;
  supportUrl: string | null;
  /** Opens a session if this browser has none. Call it before anything that belongs to a customer. */
  open(): Promise<void>;
  setItem(variantId: string, faceMinor: number, quantity: number): Promise<void>;
  reload(): Promise<void>;
  signedIn(verified: boolean): void;
}
const Ctx = createContext<Shop | null>(null);
export const useShop = (): Shop => useContext(Ctx)!;

export function ShopProvider({ children, supportUrl }: { children: ReactNode; supportUrl: string | null }) {
  const [cart, setCart] = useState<CartView | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const opening = useRef<Promise<void> | null>(null);

  const reload = useCallback(async () => setCart(await api<CartView>('GET', '/cart')), []);
  const open = useCallback(() => {
    opening.current ??= api<{ verified: boolean }>('POST', '/session').then(
      s => setVerified(s.verified),
      e => { opening.current = null; throw e; },
    );
    return opening.current;
  }, []);
  const setItem = useCallback(async (variantId: string, faceMinor: number, quantity: number) => {
    await open();
    setCart(await api<CartView>('PUT', '/cart/items', { variantId, faceMinor, quantity }));
  }, [open]);

  useEffect(() => { reload().catch(() => {}); }, [reload]);

  const value = useMemo(() => ({
    cart, verified, supportUrl, open, setItem, reload, count: cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0,
    signedIn: (v: boolean) => { setVerified(v); if (!v) opening.current = null; void reload().catch(() => {}); },
  }), [cart, verified, supportUrl, open, setItem, reload]);
  return <Ctx value={value}>{children}</Ctx>;
}
