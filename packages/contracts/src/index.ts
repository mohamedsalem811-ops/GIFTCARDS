import { z } from 'zod';

/** Money crosses the API as integers: LYD in thousandths, card face values in their own minor unit. */
const minor = z.number().int().positive().max(1_000_000_000);

/** Libyan mobile number, stored as +2189XXXXXXXX. Accepts 09…, 9…, 2189… and +2189…, with Arabic digits. */
export const phone = z.string().max(40).transform((raw, ctx) => {
  const digits = raw
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660))
    .replace(/[\s\-()]/g, '')
    .replace(/^(\+|00)/, '');
  const m = /^(?:218)?0?(9[0-9]\d{7})$/.exec(digits);
  if (!m) {
    ctx.addIssue({ code: 'custom', message: 'INVALID_PHONE' });
    return z.NEVER;
  }
  return `+218${m[1]}`;
});

const name = z.string().trim().min(2).max(40).regex(/^[^<>{}\p{Cc}]+$/u);

export const cartItem = z.object({ variantId: z.uuid(), faceMinor: minor, quantity: z.number().int().min(0).max(10) });
export const orderItem = cartItem.extend({ quantity: z.number().int().min(1).max(10) });

export const createOrder = z.object({
  items: z.array(orderItem).min(1).max(10),
  firstName: name,
  lastName: name,
  phone,
  gift: z.object({ phone, message: z.string().trim().max(200).optional() }).optional(),
  /** What the customer saw. The order is refused if the price has moved since. */
  expectedTotalMinor: minor,
});
export type CreateOrder = z.output<typeof createOrder>;

export const startPayment = z.object({ method: z.enum(['EZONE', 'BALANCE']) });
export const requestRefund = z.object({ destination: z.enum(['BALANCE', 'GATEWAY']) });
/** The address Expo gives one installed app. */
export const pushDevice = z.object({ token: z.string().regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,120}\]$/) });
export const deleteAccount = z.object({ code: z.string().regex(/^\d{6}$/), balanceMinor: z.number().int().min(0).max(1_000_000_000_000) });
export const requestOtp = z.object({ phone });
export const verifyOtp = z.object({ phone, code: z.string().regex(/^\d{6}$/) });
export const catalogQuery = z.object({
  q: z.string().trim().max(60).optional(),
  category: z.string().max(30).optional(),
  region: z.string().max(8).optional(),
});

export const orderStatuses = ['AWAITING_PAYMENT', 'EXPIRED', 'PROCESSING', 'NEEDS_REVIEW', 'COMPLETED'] as const;
export type OrderStatus = (typeof orderStatuses)[number];
export const itemStatuses = ['PENDING', 'PROCESSING', 'DELIVERED', 'REFUND_PENDING', 'REFUNDED'] as const;
export type ItemStatus = (typeof itemStatuses)[number];

export interface VariantView {
  id: string;
  currency: string;
  minFaceMinor: number;
  maxFaceMinor: number;
  /** Price of the smallest value, or null when it cannot be sold now. */
  priceMinor: number | null;
}
export interface ProductView {
  id: string;
  slug: string;
  brand: string;
  name: string;
  category: string;
  region: string;
  imageKey: string | null;
  fromMinor: number | null;
  /** Other spellings people search with. */
  searchText: string;
  variants: VariantView[];
}
export interface ProductDetail extends ProductView {
  color: string | null;
  aboutAr: string | null;
  redeemAr: string | null;
  termsAr: string | null;
}
export interface CartView {
  items: { variantId: string; productId: string; slug: string; name: string; region: string; imageKey: string | null; currency: string; faceMinor: number; quantity: number; unitMinor: number | null }[];
  totalMinor: number | null;
}
export interface OrderView {
  id: string;
  number: string;
  status: OrderStatus;
  totalMinor: number;
  priceExpiresAt: string;
  createdAt: string;
  paidMethod: string | null;
  giftTo: string | null;
  /** Money owed to the customer: waiting for their choice, or on its way back through the gateway. */
  refund: { chooseMinor: number; sendingMinor: number };
  items: (CardView & { priceMinor: number; productSlug: string })[];
}
export interface CardView {
  id: string;
  name: string;
  region: string;
  imageKey: string | null;
  currency: string;
  faceMinor: number;
  status: ItemStatus;
  /** The code was opened at least once. */
  opened: boolean;
  redeemAr: string | null;
}
export interface GiftView {
  orderId: string;
  from: string;
  message: string | null;
  items: CardView[];
}
export interface BalanceView {
  minor: number;
  moves: { kind: 'REFUND' | 'PURCHASE'; minor: number; order: string; at: string }[];
}
export interface PaymentMethodsView {
  ezone: { available: boolean; logos: { key: string; name: string }[] };
}
export interface PaymentView {
  orderId: string;
  state: 'WAITING' | 'PAID' | 'NOT_PAID' | 'REVIEW';
}
export interface ApiError {
  error: { code: string; details?: unknown };
}
export * from './admin.js';
