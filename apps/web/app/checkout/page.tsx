import type { Metadata } from 'next';
import { Checkout, type Line } from '@/components/checkout';
import { paymentMethods, product } from '@/lib/server';

export const metadata: Metadata = { title: 'الدفع', robots: { index: false } };

/** `?card=playstation-us&v=1000&q=1` buys one card at once. Without it, the cart is paid. */
export default async function Page({ searchParams }: PageProps<'/checkout'>) {
  const { card, v, q } = await searchParams;
  const [pay, p] = await Promise.all([paymentMethods(), typeof card === 'string' ? product(card) : null]);
  const variant = p?.variants.find(x => x.minFaceMinor === Number(v) && x.maxFaceMinor === Number(v));
  const quantity = Math.min(10, Math.max(1, Math.trunc(Number(q)) || 1));
  const now: Line | null = p && variant
    ? { variantId: variant.id, slug: p.slug, name: p.name, region: p.region, imageKey: p.imageKey, currency: variant.currency, faceMinor: variant.minFaceMinor, quantity, unitMinor: variant.priceMinor }
    : null;
  return <Checkout key={now ? `${now.variantId}${quantity}` : 'cart'} now={now} pay={pay} />;
}
