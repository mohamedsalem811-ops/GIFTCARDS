import type { CartView, PriceRow, ProductDetail, ProductView } from '@leptis/contracts';
import type { Db, Q } from './db.js';
import { AppError } from './errors.js';
import { costInLyd, costOfFace, feeOf, sellPrice } from './pricing.js';
import { rateState, type RateState } from './rates.js';
import { getSettings, type Settings } from './settings.js';

interface Pricing {
  rate: RateState;
  feeBps: number;
  pricing: Settings<'pricing'>;
  sales: Settings<'sales'>;
}

interface Offer {
  variant_id: string;
  product_id: string;
  slug: string;
  brand: string;
  color: string | null;
  about_ar: string | null;
  search: string;
  name: string;
  category: string;
  region: string;
  image_key: string | null;
  redeem_ar: string | null;
  terms_ar: string | null;
  face_ccy: string;
  min_minor: bigint;
  max_minor: bigint;
  margin_bps: number | null;
  cost_ratio: string | null;
  vault_cost: bigint | null;
}

export interface Line {
  variantId: string;
  faceMinor: bigint;
  quantity: number;
}
export interface QuotedLine extends Line {
  unitMinor: bigint;
}

export async function pricingContext(q: Q): Promise<Pricing> {
  const [rate, pricing, sales] = [await rateState(q), await getSettings(q, 'pricing'), await getSettings(q, 'sales')];
  // The customer chooses the method on Ezone's page, after the price is fixed. So price for the dearest one.
  const fee = await q.one<{ f: number }>('SELECT coalesce(max(fee_bps),0)::int f FROM payment_methods WHERE is_enabled');
  return { rate, feeBps: fee!.f, pricing, sales };
}

export class CatalogService {
  constructor(private readonly db: Db) {}

  private offers(q: Q, c: Pricing, where: string, params: unknown[]): Promise<Offer[]> {
    const n = params.length;
    return q.query<Offer>(
      `SELECT v.id variant_id, p.id product_id, b.slug || '-' || lower(p.region) slug, b.slug brand, b.color, b.about_ar, b.search, b.name, b.category, p.region, p.image_key,
              b.redeem_ar, b.terms_ar, v.face_ccy, v.min_minor, v.max_minor,
              coalesce(p.margin_bps, cat.margin_bps, $${n + 1}::int) margin_bps, src.cost_ratio, stock.vault_cost
       FROM variants v JOIN products p ON p.id=v.product_id JOIN brands b ON b.id=p.brand_id JOIN categories cat ON cat.code=b.category
       LEFT JOIN LATERAL (
         SELECT si.cost_ratio FROM supplier_items si JOIN suppliers s ON s.code=si.supplier
         WHERE si.variant_id=v.id AND si.in_stock AND si.cost_ratio IS NOT NULL AND s.is_enabled AND $${n + 2}::boolean
           AND s.last_sync_ok_at > now() - make_interval(secs => $${n + 3}::float8 * 3600)
           AND s.balance_cents >= ceil(v.min_minor * si.cost_ratio)
         ORDER BY s.priority, si.cost_ratio LIMIT 1) src ON true
       LEFT JOIN LATERAL (
         SELECT max(vc.cost_cents) vault_cost FROM vault_codes vc
         WHERE vc.variant_id=v.id AND vc.face_minor=v.min_minor AND v.min_minor=v.max_minor AND vc.status='AVAILABLE') stock ON true
       WHERE p.is_active AND v.is_active AND ${where}
       ORDER BY p.sort, b.name, p.region, v.min_minor`,
      [...params, c.pricing.marginBps, c.sales.supplierOpen, c.sales.supplierStaleHours],
    );
  }

  private unit(o: Offer, face: bigint, c: Pricing): bigint | null {
    const cost = o.cost_ratio !== null ? costOfFace(face, o.cost_ratio) : o.vault_cost;
    if (cost === null || cost <= 0n || o.margin_bps === null || c.rate.rateMicro === null) return null;
    if (o.margin_bps + c.feeBps >= 10000) return null;
    return sellPrice(cost, c.rate.rateMicro, { marginBps: o.margin_bps, feeBps: c.feeBps, bufferBps: c.pricing.bufferBps });
  }

  async list(f: { q?: string; category?: string; region?: string }): Promise<ProductView[]> {
    const c = await pricingContext(this.db);
    const like = f.q ? `%${f.q.replace(/[\\%_]/g, '\\$&')}%` : null;
    const rows = await this.offers(this.db, c,
      `($1::text IS NULL OR b.name ILIKE $1 OR b.search ILIKE $1) AND ($2::text IS NULL OR b.category=$2) AND ($3::text IS NULL OR p.region=$3)`,
      [like, f.category ?? null, f.region ?? null]);
    return group(rows, (o, face) => this.unit(o, face, c));
  }

  async product(slug: string): Promise<ProductDetail> {
    const c = await pricingContext(this.db);
    const rows = await this.offers(this.db, c, `b.slug || '-' || lower(p.region) = $1`, [slug]);
    const [p] = group(rows, (o, face) => this.unit(o, face, c));
    if (!p) throw new AppError('NOT_FOUND', 404);
    return { ...p, color: rows[0]!.color, aboutAr: rows[0]!.about_ar, redeemAr: rows[0]!.redeem_ar, termsAr: rows[0]!.terms_ar };
  }

  /** What one value of each of the first products costs, sells for and earns. Shown to staff before and after a change. */
  async sample(q: Q, limit = 10): Promise<PriceRow[]> {
    const c = await pricingContext(q);
    const first = new Map<string, Offer>();
    for (const o of await this.offers(q, c, 'true', [])) {
      const kept = first.get(o.product_id);
      if (!kept || (kept.min_minor < 1000n && o.min_minor <= 1000n)) first.set(o.product_id, o); // about ten units of its currency
    }
    return [...first.values()].slice(0, limit).map(o => {
      const cents = o.cost_ratio !== null ? costOfFace(o.min_minor, o.cost_ratio) : o.vault_cost;
      const cost = cents !== null && c.rate.rateMicro !== null ? costInLyd(cents, c.rate.rateMicro) : null;
      const price = this.unit(o, o.min_minor, c);
      return {
        id: o.variant_id, name: o.name, region: o.region, currency: o.face_ccy, faceMinor: Number(o.min_minor), marginBps: o.margin_bps,
        costMinor: cost === null ? null : Number(cost), priceMinor: price === null ? null : Number(price),
        profitMinor: price === null || cost === null ? null : Number(price - feeOf(price, c.feeBps) - cost),
      };
    });
  }

  /** Prices lines now. Throws when something cannot be sold. */
  async quote(q: Q, lines: Line[], c?: Pricing): Promise<{ lines: QuotedLine[]; totalMinor: bigint; context: Pricing }> {
    const context = c ?? (await pricingContext(q));
    if (context.rate.rateMicro === null) throw new AppError('SALES_PAUSED', 503);
    const offers = new Map((await this.offers(q, context, 'v.id = ANY($1::uuid[])', [lines.map(l => l.variantId)])).map(o => [o.variant_id, o]));
    const out = lines.map(l => {
      const o = offers.get(l.variantId);
      const inRange = o && l.faceMinor >= o.min_minor && l.faceMinor <= o.max_minor;
      const unitMinor = o && inRange ? this.unit(o, l.faceMinor, context) : null;
      if (unitMinor === null) throw new AppError('ITEM_UNAVAILABLE', 409, { variantId: l.variantId });
      return { ...l, unitMinor };
    });
    return { lines: out, totalMinor: out.reduce((s, l) => s + l.unitMinor * BigInt(l.quantity), 0n), context };
  }

  async setCartItem(customerId: string, line: Line): Promise<void> {
    if (line.quantity === 0) {
      await this.db.query('DELETE FROM cart_items WHERE customer_id=$1 AND variant_id=$2 AND face_minor=$3', [customerId, line.variantId, line.faceMinor]);
      return;
    }
    await this.db.tx(async q => {
      await q.query('SELECT 1 FROM customers WHERE id=$1 FOR UPDATE', [customerId]);
      const r = await q.one(
        `INSERT INTO cart_items(customer_id, variant_id, face_minor, quantity)
         SELECT $1, v.id, $3, $4 FROM variants v WHERE v.id=$2 AND v.is_active AND $3 BETWEEN v.min_minor AND v.max_minor
         ON CONFLICT (customer_id, variant_id, face_minor) DO UPDATE SET quantity=EXCLUDED.quantity RETURNING quantity`,
        [customerId, line.variantId, line.faceMinor, line.quantity]);
      if (!r) throw new AppError('ITEM_UNAVAILABLE', 409, { variantId: line.variantId });
      const n = await q.one<{ n: number }>('SELECT count(*)::int n FROM cart_items WHERE customer_id=$1', [customerId]);
      if (n!.n > 10) throw new AppError('CART_FULL', 409);
    });
  }

  async cart(customerId: string): Promise<CartView> {
    const c = await pricingContext(this.db);
    const rows = await this.db.query<{ variant_id: string; face_minor: bigint; quantity: number }>(
      'SELECT variant_id, face_minor, quantity FROM cart_items WHERE customer_id=$1 ORDER BY added_at', [customerId]);
    if (rows.length === 0) return { items: [], totalMinor: 0 };
    const offers = new Map((await this.offers(this.db, c, 'v.id = ANY($1::uuid[])', [rows.map(r => r.variant_id)])).map(o => [o.variant_id, o]));
    const items = rows.flatMap(r => {
      const o = offers.get(r.variant_id);
      if (!o) return []; // withdrawn from the shop
      const unit = this.unit(o, r.face_minor, c);
      return [{
        variantId: r.variant_id, productId: o.product_id, slug: o.slug, name: o.name, region: o.region, imageKey: o.image_key, currency: o.face_ccy,
        faceMinor: Number(r.face_minor), quantity: r.quantity, unitMinor: unit === null ? null : Number(unit),
      }];
    });
    const totalMinor = items.some(i => i.unitMinor === null) ? null : items.reduce((s, i) => s + i.unitMinor! * i.quantity, 0);
    return { items, totalMinor };
  }
}

function group(rows: Offer[], unit: (o: Offer, face: bigint) => bigint | null): ProductView[] {
  const out = new Map<string, ProductView>();
  for (const o of rows) {
    let p = out.get(o.product_id);
    if (!p) {
      p = { id: o.product_id, slug: o.slug, brand: o.brand, name: o.name, category: o.category, region: o.region, imageKey: o.image_key, fromMinor: null, searchText: o.search, variants: [] };
      out.set(o.product_id, p);
    }
    const price = unit(o, o.min_minor);
    const priceMinor = price === null ? null : Number(price);
    p.variants.push({ id: o.variant_id, currency: o.face_ccy, minFaceMinor: Number(o.min_minor), maxFaceMinor: Number(o.max_minor), priceMinor });
    if (priceMinor !== null && (p.fromMinor === null || priceMinor < p.fromMinor)) p.fromMinor = priceMinor;
  }
  return [...out.values()];
}
