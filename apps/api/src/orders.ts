import { createHash } from 'node:crypto';
import type { CardView, CreateOrder, GiftView, ItemStatus, OrderStatus, OrderView } from '@leptis/contracts';
import type { Session } from './auth.js';
import type { CatalogService, QuotedLine } from './catalog.js';
import { type Db, isUnique, type Q } from './db.js';
import { AppError } from './errors.js';
import { acc, post } from './ledger.js';
import type { SuppliersService } from './suppliers.js';
import type { Vault } from './vault.js';

export interface OrderRow {
  id: string;
  number: bigint;
  buyer_id: string;
  channel: 'WEB' | 'ANDROID' | 'IOS' | 'B2B';
  first_name: string;
  last_name: string;
  phone: string;
  total_minor: bigint;
  fee_bps: number;
  rate_micro: bigint;
  price_expires: Date;
  status: OrderStatus;
  paid_at: Date | null;
}

interface CardRow {
  id: string;
  name: string;
  region: string;
  image_key: string | null;
  slug: string;
  redeem_ar: string | null;
  face_ccy: string;
  face_minor: bigint;
  price_minor: bigint;
  status: ItemStatus;
  opened: boolean;
}
const cardsSql = `SELECT i.id, b.name, p.region, p.image_key, b.slug || '-' || lower(p.region) slug, b.redeem_ar, v.face_ccy, i.face_minor, i.price_minor, i.status,
    EXISTS (SELECT 1 FROM code_reveals c WHERE c.item_id=i.id) opened
  FROM order_items i JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id JOIN brands b ON b.id=p.brand_id
  WHERE i.order_id=$1 ORDER BY b.name, i.face_minor, i.id`;
const cardView = (i: CardRow): CardView => ({
  id: i.id, name: i.name, region: i.region, imageKey: i.image_key, currency: i.face_ccy, faceMinor: Number(i.face_minor), status: i.status, opened: i.opened, redeemAr: i.redeem_ar,
});

export const orderNumber = (n: bigint): string => `LC-${n}`;

/** Holds local codes for the unpaid items of an order. Items without one are bought from the supplier after payment. */
export async function reserveLocal(q: Q, orderId: string, until: Date): Promise<void> {
  const items = await q.query<{ id: string; variant_id: string; face_minor: bigint }>(
    `SELECT i.id, i.variant_id, i.face_minor FROM order_items i
     WHERE i.order_id=$1 AND i.status='PENDING' AND NOT EXISTS (SELECT 1 FROM vault_codes v WHERE v.item_id=i.id AND v.status IN ('RESERVED','SOLD'))
     ORDER BY i.id`, [orderId]);
  for (const i of items) {
    await q.query(
      `UPDATE vault_codes SET status='RESERVED', item_id=$1, reserved_until=$4 WHERE id=(
         SELECT id FROM vault_codes WHERE variant_id=$2 AND face_minor=$3 AND status='AVAILABLE' LIMIT 1 FOR UPDATE SKIP LOCKED)`,
      [i.id, i.variant_id, i.face_minor, until]);
  }
}

export async function releaseLocal(q: Q, orderId: string): Promise<void> {
  await q.query(
    `UPDATE vault_codes SET status='AVAILABLE', item_id=NULL, reserved_until=NULL
     WHERE status='RESERVED' AND item_id IN (SELECT id FROM order_items WHERE order_id=$1)`, [orderId]);
}

/** Marks the order finished once no card is still being delivered. */
export async function settleOrder(q: Q, orderId: string): Promise<void> {
  await q.query(
    `UPDATE orders o SET status='COMPLETED', attention=NULL WHERE id=$1 AND status='PROCESSING'
       AND NOT EXISTS (SELECT 1 FROM order_items i WHERE i.order_id=o.id AND i.status IN ('PENDING','PROCESSING'))`, [orderId]);
}

export class OrdersService {
  constructor(
    private readonly db: Db,
    private readonly catalog: CatalogService,
    private readonly suppliers: SuppliersService,
    private readonly vault: Vault,
  ) {}

  async create(session: Session, key: string, input: CreateOrder, channel: 'WEB' | 'ANDROID' | 'IOS' = 'WEB'): Promise<OrderView> {
    if (!/^[\w-]{16,80}$/.test(key)) throw new AppError('BAD_IDEMPOTENCY_KEY');
    const requestHash = createHash('sha256').update(JSON.stringify(input)).digest();
    const existing = await this.existing(session.customerId, key, requestHash);
    if (existing) return existing;

    // The same card on two lines counts as one line.
    const merged = new Map<string, { variantId: string; faceMinor: bigint; quantity: number }>();
    for (const i of input.items) {
      const k = `${i.variantId}:${i.faceMinor}`;
      const line = merged.get(k);
      if (line) line.quantity += i.quantity;
      else merged.set(k, { variantId: i.variantId, faceMinor: BigInt(i.faceMinor), quantity: i.quantity });
    }
    if ([...merged.values()].some(l => l.quantity > 10)) throw new AppError('QUANTITY_LIMIT', 409);

    const quote = await this.catalog.quote(this.db, [...merged.values()]);
    if (quote.totalMinor !== BigInt(input.expectedTotalMinor)) throw new AppError('PRICE_CHANGED', 409, { totalMinor: Number(quote.totalMinor) });
    await this.checkStock(quote.lines);

    const { sales, pricing, feeBps, rate } = quote.context;
    if (!sales.launched && !(session.phone && sales.testPhones.includes(session.phone))) throw new AppError('NOT_OPEN_YET', 503);
    try {
      const id = await this.db.tx(async q => {
        await q.query('SELECT 1 FROM customers WHERE id=$1 FOR UPDATE', [session.customerId]);
        const open = await q.one<{ n: number }>(`SELECT count(*)::int n FROM orders WHERE buyer_id=$1 AND status='AWAITING_PAYMENT' AND price_expires > now()`, [session.customerId]);
        if (open!.n >= 5) throw new AppError('TOO_MANY_OPEN_ORDERS', 429);
        await this.checkLimits(q, session, input.phone, quote.totalMinor, sales);

        const o = await q.one<{ id: string; price_expires: Date }>(
          `INSERT INTO orders(buyer_id, channel, idempotency_key, request_hash, first_name, last_name, phone, gift_phone, gift_message,
                              total_minor, fee_bps, rate_micro, price_expires)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now() + make_interval(mins => $13)) RETURNING id, price_expires`,
          [session.customerId, channel, key, requestHash, input.firstName, input.lastName, input.phone, input.gift?.phone ?? null,
            input.gift?.message ?? null, quote.totalMinor, feeBps, rate.rateMicro, pricing.priceHoldMinutes]);
        for (const l of quote.lines) {
          await q.query(
            `INSERT INTO order_items(order_id, variant_id, face_minor, price_minor) SELECT $1,$2,$3,$4 FROM generate_series(1,$5::int)`,
            [o!.id, l.variantId, l.faceMinor, l.unitMinor, l.quantity]);
        }
        await reserveLocal(q, o!.id, o!.price_expires);
        return o!.id;
      });
      return await this.view(session, id);
    } catch (e) {
      // Two identical requests at once: the second returns the first one's order.
      if (isUnique(e, 'orders_buyer_id_idempotency_key_key')) return (await this.existing(session.customerId, key, requestHash))!;
      throw e;
    }
  }

  private async existing(buyer: string, key: string, requestHash: Buffer): Promise<OrderView | null> {
    const r = await this.db.one<{ id: string; request_hash: Buffer }>('SELECT id, request_hash FROM orders WHERE buyer_id=$1 AND idempotency_key=$2', [buyer, key]);
    if (!r) return null;
    if (!r.request_hash.equals(requestHash)) throw new AppError('IDEMPOTENCY_CONFLICT', 409);
    return this.view({ customerId: buyer }, r.id);
  }

  /** Asks before the customer pays, so nobody pays for a card that has run out. */
  async checkStock(lines: QuotedLine[]): Promise<void> {
    await Promise.all(lines.map(async l => {
      const local = await this.db.one<{ n: number }>(`SELECT count(*)::int n FROM vault_codes WHERE variant_id=$1 AND face_minor=$2 AND status='AVAILABLE'`, [l.variantId, l.faceMinor]);
      if (local!.n >= l.quantity) return;
      const sources = await this.db.query<{ supplier: string; sku: string }>(
        `SELECT si.supplier, si.sku FROM supplier_items si JOIN suppliers s ON s.code=si.supplier
         WHERE si.variant_id=$1 AND si.in_stock AND s.is_enabled ORDER BY s.priority`, [l.variantId]);
      for (const s of sources) {
        const stock = await this.suppliers.get(s.supplier)?.checkStock(s.sku, l.faceMinor, l.quantity).catch(() => 'UNKNOWN' as const);
        if (stock === 'AVAILABLE') return;
        if (stock === 'OUT') await this.db.query('UPDATE supplier_items SET in_stock=false WHERE supplier=$1 AND sku=$2', [s.supplier, s.sku]);
      }
      throw new AppError('ITEM_UNAVAILABLE', 409, { variantId: l.variantId });
    }));
  }

  private async checkLimits(q: Q, session: Session, phone: string, total: bigint, sales: { storeDailyCapMinor: number | null; guestDailyLimitMinor: number | null; verifiedDailyLimitMinor: number | null }): Promise<void> {
    if (sales.storeDailyCapMinor !== null) {
      const r = await q.one<{ s: string }>(`SELECT coalesce(sum(total_minor),0)::text s FROM orders WHERE paid_at > now() - interval '24 hours'`);
      if (BigInt(r!.s) + total > BigInt(sales.storeDailyCapMinor)) throw new AppError('STORE_CAP', 503);
    }
    const limit = session.verified ? sales.verifiedDailyLimitMinor : sales.guestDailyLimitMinor;
    if (limit !== null) {
      const r = await q.one<{ s: string }>(
        `SELECT coalesce(sum(total_minor),0)::text s FROM orders WHERE paid_at > now() - interval '24 hours' AND (buyer_id=$1 OR phone=$2)`, [session.customerId, phone]);
      if (BigInt(r!.s) + total > BigInt(limit)) throw new AppError('DAILY_LIMIT', 409, { limitMinor: limit });
    }
  }

  async view(session: Pick<Session, 'customerId'>, orderId: string): Promise<OrderView> {
    const o = await this.db.one<OrderRow & { created_at: Date; gift_phone: string | null; paid_method: string | null; choose: string; sending: string }>(
      `SELECT o.*, CASE WHEN o.paid_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payment_attempts a WHERE a.order_id=o.id AND a.status IN ('PAID','PAID_LATE'))
                THEN 'رصيد ليبتس كارد'
                ELSE (SELECT paid_method FROM payment_attempts a WHERE a.order_id=o.id AND a.status IN ('PAID','PAID_LATE') LIMIT 1) END paid_method,
              (SELECT coalesce(sum(amount_minor),0)::text FROM refunds r WHERE r.order_id=o.id AND r.status='PENDING' AND r.destination IS NULL) choose,
              (SELECT coalesce(sum(amount_minor),0)::text FROM refunds r WHERE r.order_id=o.id AND r.status='PENDING' AND r.destination IS NOT NULL) sending
       FROM orders o WHERE o.id=$1 AND o.buyer_id=$2`, [orderId, session.customerId]);
    if (!o) throw new AppError('NOT_FOUND', 404);
    const items = await this.db.query<CardRow>(cardsSql, [orderId]);
    return {
      id: o.id, number: orderNumber(o.number), status: o.status, totalMinor: Number(o.total_minor), priceExpiresAt: o.price_expires.toISOString(),
      createdAt: o.created_at.toISOString(), paidMethod: o.paid_method, giftTo: o.gift_phone,
      refund: { chooseMinor: Number(o.choose), sendingMinor: Number(o.sending) },
      items: items.map(i => ({ ...cardView(i), priceMinor: Number(i.price_minor), productSlug: i.slug })),
    };
  }

  /** Cards other people sent to this verified number. Shows neither the price nor the sender's number. */
  async gifts(session: Session): Promise<GiftView[]> {
    if (!session.phone) return [];
    const orders = await this.db.query<{ id: string; first_name: string; last_name: string; gift_message: string | null }>(
      `SELECT id, first_name, last_name, gift_message FROM orders WHERE gift_phone=$1 AND paid_at IS NOT NULL ORDER BY paid_at DESC LIMIT 50`, [session.phone]);
    const all = await Promise.all(orders.map(async o => ({
      orderId: o.id, from: `${o.first_name} ${o.last_name}`, message: o.gift_message,
      items: (await this.db.query<CardRow>(cardsSql, [o.id])).filter(i => i.status === 'DELIVERED').map(cardView),
    })));
    return all.filter(g => g.items.length > 0);
  }

  async list(session: Session): Promise<OrderView[]> {
    const rows = await this.db.query<{ id: string }>('SELECT id FROM orders WHERE buyer_id=$1 ORDER BY created_at DESC LIMIT 50', [session.customerId]);
    return Promise.all(rows.map(r => this.view(session, r.id)));
  }

  /** Shows a delivered code to the buyer, or to the person it was sent to, and records that it was seen. */
  async reveal(session: Session, orderId: string, itemId: string, ip: string | null): Promise<Record<string, string>> {
    const c = await this.db.one<{ id: string; ciphertext: Buffer; wrapped_key: Buffer }>(
      `SELECT v.id, v.ciphertext, v.wrapped_key FROM order_items i JOIN orders o ON o.id=i.order_id JOIN vault_codes v ON v.item_id=i.id AND v.status='SOLD'
       WHERE i.id=$1 AND o.id=$2 AND (o.buyer_id=$3 OR o.gift_phone=$4) AND i.status='DELIVERED'`, [itemId, orderId, session.customerId, session.phone]);
    if (!c) throw new AppError('NOT_FOUND', 404);
    const payload = await this.vault.open(c.id, c.ciphertext, c.wrapped_key);
    await this.db.query('INSERT INTO code_reveals(item_id, customer_id, ip) VALUES($1,$2,$3)', [itemId, session.customerId, ip]);
    return payload;
  }

  /**
   * The customer chooses where the money of undelivered cards goes. Balance is immediate, the gateway is done by a person.
   * The choice is final: otherwise the same money could go back twice.
   */
  async chooseRefund(session: Session, orderId: string, destination: 'BALANCE' | 'GATEWAY'): Promise<{ amountMinor: number }> {
    if (destination === 'BALANCE' && !session.verified) throw new AppError('LOGIN_REQUIRED', 403);
    return this.db.tx(async q => {
      const o = await q.one('SELECT id FROM orders WHERE id=$1 AND buyer_id=$2 FOR UPDATE', [orderId, session.customerId]);
      if (!o) throw new AppError('NOT_FOUND', 404);
      const rows = await q.query<{ id: string; item_id: string | null; amount_minor: bigint }>(
        `SELECT id, item_id, amount_minor FROM refunds WHERE order_id=$1 AND status='PENDING' AND destination IS NULL ORDER BY id FOR UPDATE`, [orderId]);
      if (rows.length === 0) throw new AppError('NOTHING_TO_REFUND', 409);
      for (const r of rows) {
        if (destination === 'GATEWAY') {
          await q.query(`UPDATE refunds SET destination='GATEWAY' WHERE id=$1`, [r.id]);
          continue;
        }
        await post(q, `refund:${r.id}`, [
          { account: acc.refunds, ccy: 'LYD', minor: r.amount_minor },
          { account: acc.balance(session.customerId), ccy: 'LYD', minor: -r.amount_minor },
        ]);
        await q.query(`UPDATE refunds SET destination='BALANCE', status='DONE', done_at=now() WHERE id=$1`, [r.id]);
        if (r.item_id) await q.query(`UPDATE order_items SET status='REFUNDED' WHERE id=$1`, [r.item_id]);
      }
      return { amountMinor: Number(rows.reduce((s, r) => s + r.amount_minor, 0n)) };
    });
  }
}

/** Takes a paid card out of delivery and records that its money is owed back. */
export async function owedBack(q: Q, item: { id: string; order_id: string; price_minor: bigint }, reason: string): Promise<void> {
  await q.query(`UPDATE order_items SET status='REFUND_PENDING' WHERE id=$1`, [item.id]);
  await q.query('INSERT INTO refunds(order_id, item_id, amount_minor, reason) VALUES($1,$2,$3,$4) ON CONFLICT (item_id) DO NOTHING', [item.order_id, item.id, item.price_minor, reason]);
  await post(q, `owed:${item.id}`, [
    { account: acc.orders, ccy: 'LYD', minor: item.price_minor },
    { account: acc.refunds, ccy: 'LYD', minor: -item.price_minor },
  ]);
}
