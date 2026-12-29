/** Natural size of each file in /public/pay, trimmed to the logo. */
const sizes: Record<string, [w: number, h: number]> = {
  moamalat: [248, 132], sadad: [260, 105], mobicash: [225, 132], edfali: [201, 132], masrafy: [260, 76], sahara: [260, 85], onepay: [150, 132], yussor: [260, 102],
  tadawul: [260, 71], numo: [260, 88], gpay: [201, 132], evo: [216, 132], hawelli: [132, 132], smartpay: [260, 92],
};
/** Wide and square logos get the same area, so none looks louder than the others. */
export function logoSize(key: string): { width: number; height: number } | null {
  const s = sizes[key];
  if (!s) return null;
  const [w, h] = s;
  const k = Math.min(Math.sqrt(2600 / (w * h)), 84 / w, 42 / h);
  return { width: Math.round(w * k), height: Math.round(h * k) };
}
