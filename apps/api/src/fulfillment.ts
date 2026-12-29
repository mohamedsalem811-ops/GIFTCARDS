import { randomUUID } from 'node:crypto';
import type { FulfillmentResult } from '@leptis/suppliers';
import { type Db, isUnique, type Q } from './db.js';
import { AppError } from './errors.js';
import { acc, type Line, post } from './ledger.js';
import { orderNumber, owedBack, settleOrder } from './orders.js';
import { notify } from './payments.js';
import { getSettings } from './settings.js';
import { costInLyd, costOfFace } from './pricing.js';
import type { SuppliersService } from './suppliers.js';
import type { Vault } from './vault.js';

interface Item {
  id: string;
  order_id: string;
  variant_id: string;
  face_minor: bigint;
  price_minor: bigint;
  tries: number;
  fee_bps: number;
  rate_micro: bigint;
}
interface Fulfillment {
  reference: string;
  supplier: string;
  sku: string;
  status: string;
  created_at: Date;
}

/** The supplier told us in writing that it never issued this card. The next source is tried, or the money goes back. */
export async function supplierRefused(q: Q, itemId: string): Promise<void> {
  const i = await q.one<{ order_id: string }>(`SELECT order_id FROM order_items WHERE id=$1 AND status='PROCESSING'`, [itemId]);
  if (!i) throw new AppError('NOTHING_TO_DECIDE', 409);
  await q.query('SELECT 1 FROM orders WHERE id=$1 FOR UPDATE', [i.order_id]);
  const f = await q.one(`UPDATE fulfillments SET status='REJECTED', reason='confirmed by staff' WHERE item_id=$1 AND status IN ('SENT','PROCESSING','UNKNOWN') RETURNING reference`, [itemId]);
  if (!f) throw new AppError('NOTHING_TO_DECIDE', 409);
  await q.query(`UPDATE orders SET attention=NULL WHERE id=$1`, [i.order_id]);
  await q.query(`UPDATE order_items SET next_run_at=now() WHERE id=$1 AND status='PROCESSING'`, [itemId]);
}

/** Longer than the slowest supplier call. If a worker dies, another takes the card after this. */
const LEASE_SECONDS = 150;
const REVIEW_AFTER_MIN = 30;

export class FulfillmentService {
  constructor(private readonly db: Db, private readonly suppliers: SuppliersService, private readonly vault: Vault) {}

  async runDue(limit = 10): Promise<number> {
    const items = await this.db.query<Item>(
      `UPDATE order_items i SET status='PROCESSING', tries=i.tries+1, next_run_at=now()+make_interval(secs => $2)
       FROM orders o WHERE o.id=i.order_id AND i.id IN (
         SELECT i2.id FROM order_items i2 JOIN orders o2 ON o2.id=i2.order_id
         WHERE i2.status IN ('PENDING','PROCESSING') AND i2.next_run_at <= now() AND o2.status='PROCESSING'
         ORDER BY i2.next_run_at LIMIT $1 FOR UPDATE OF i2 SKIP LOCKED)
       RETURNING i.id, i.order_id, i.variant_id, i.face_minor, i.price_minor, i.tries, o.fee_bps, o.rate_micro`, [limit, LEASE_SECONDS]);
    await Promise.all(items.map(i => this.deliver(i).catch(e => console.error(`delivery of item ${i.id}: ${(e as Error).message}`))));
    return items.length;
  }

  private async deliver(item: Item): Promise<void> {
    if (await this.fromVault(item)) return;

    let f = await this.db.one<Fulfillment>(`SELECT * FROM fulfillments WHERE item_id=$1 AND status <> 'REJECTED'`, [item.id]);
    if (f) {
      // We asked before and do not know the answer. Ask what happened instead of buying again.
      const supplier = this.suppliers.get(f.supplier);
      const seen = supplier ? await supplier.lookup(f.reference).catch(() => ({ status: 'UNKNOWN' as const })) : { status: 'UNKNOWN' as const };
      // The supplier never saw it, so sending the same reference again is safe.
      const result = seen.status === 'NOT_FOUND' ? await this.buy(f, item) : seen;
      if (await this.settle(item, f, result)) return;
    }
    if (!(await getSettings(this.db, 'sales')).supplierOpen) {
      // Buying is switched off. The customer has paid, so wait instead of refunding.
      await this.db.query(`UPDATE order_items SET next_run_at=now()+interval '1 minute' WHERE id=$1`, [item.id]);
      return;
    }
    // Next supplier that has not refused this card.
    for (;;) {
      f = await this.nextSource(item);
      if (!f) return this.giveUp(item);
      if (await this.settle(item, f, await this.buy(f, item))) return;
    }
  }

  private async buy(f: Fulfillment, item: Item): Promise<FulfillmentResult> {
    try {
      return await this.suppliers.get(f.supplier)!.purchase(f.reference, { sku: f.sku, faceMinor: item.face_minor });
    } catch {
      return { status: 'UNKNOWN' }; // the call broke, but the code may have been issued
    }
  }

  /** Records the intent before calling the supplier. */
  private async nextSource(item: Item): Promise<Fulfillment | null> {
    const sources = await this.db.query<{ supplier: string; sku: string; cost_ratio: string | null }>(
      `SELECT si.supplier, si.sku, si.cost_ratio FROM supplier_items si JOIN suppliers s ON s.code=si.supplier
       WHERE si.variant_id=$1 AND si.in_stock AND s.is_enabled
         AND NOT EXISTS (SELECT 1 FROM fulfillments f WHERE f.item_id=$2 AND f.supplier=si.supplier AND f.status='REJECTED')
       ORDER BY s.priority, si.cost_ratio`, [item.variant_id, item.id]);
    for (const s of sources) {
      if (!this.suppliers.get(s.supplier) || !this.affordable(item, s.cost_ratio ? costOfFace(item.face_minor, s.cost_ratio) : null)) continue;
      return (await this.db.one<Fulfillment>('INSERT INTO fulfillments(item_id, supplier, sku) VALUES($1,$2,$3) RETURNING *', [item.id, s.supplier, s.sku]))!;
    }
    return null;
  }

  /** Never sell below cost, even when the first supplier fails and the second is dearer. */
  private affordable(item: Item, costCents: bigint | null): boolean {
    return costCents !== null && costInLyd(costCents, item.rate_micro) <= item.price_minor - (item.price_minor * BigInt(item.fee_bps)) / 10000n;
  }

  /** Returns true when there is nothing more to do now for this card. */
  private async settle(item: Item, f: Fulfillment, r: FulfillmentResult): Promise<boolean> {
    if (r.status === 'DELIVERED') {
      const rowId = randomUUID();
      const sealed = await this.vault.seal(rowId, r.payload);
      await this.db.tx(async q => {
        const live = await q.one(`UPDATE fulfillments SET status='DELIVERED', cost_cents=$2 WHERE reference=$1 AND status NOT IN ('DELIVERED','REJECTED') RETURNING reference`, [f.reference, r.costCents]);
        if (!live) return; // another worker finished it
        await q.query(
          `INSERT INTO vault_codes(id, variant_id, face_minor, ciphertext, wrapped_key, fingerprint, cost_cents, status, item_id)
           VALUES($1,$2,$3,$4,$5,$6,$7,'SOLD',$8)`, [rowId, item.variant_id, item.face_minor, sealed.ciphertext, sealed.wrappedKey, sealed.fingerprint, r.costCents, item.id]);
        await this.delivered(q, item, r.costCents, acc.supplier(f.supplier));
      }).catch(async e => {
        if (!isUnique(e, 'vault_codes_fingerprint_key')) throw e;
        // The supplier sent a code that we already hold. Do not deliver it twice. A person must ask them.
        await this.db.query(`UPDATE orders SET attention='DUPLICATE_CODE' WHERE id=$1`, [item.order_id]);
        await this.db.query(`UPDATE order_items SET next_run_at=now()+interval '1 hour' WHERE id=$1`, [item.id]);
      });
      return true;
    }
    if (r.status === 'REJECTED') {
      await this.db.query(`UPDATE fulfillments SET status='REJECTED', reason=$2 WHERE reference=$1`, [f.reference, r.reason.slice(0, 200)]);
      return false;
    }
    await this.db.query('UPDATE fulfillments SET status=$2 WHERE reference=$1', [f.reference, r.status]);
    await this.db.query('UPDATE order_items SET next_run_at=now()+make_interval(secs => $2) WHERE id=$1', [item.id, Math.min(300, 5 * 2 ** Math.min(item.tries, 6))]);
    if (Date.now() - f.created_at.getTime() > REVIEW_AFTER_MIN * 60_000) {
      await this.db.tx(async q => {
        const o = await q.one<{ number: bigint; phone: string }>(`UPDATE orders SET attention='SUPPLIER_NO_ANSWER' WHERE id=$1 RETURNING number, phone`, [item.order_id]);
        await notify(q, `slow:${item.order_id}`, o!.phone, 'DELAYED', { order: orderNumber(o!.number), orderId: item.order_id });
      });
    }
    return true;
  }

  /** Uses the code held for this card, or any free local one. */
  private fromVault(item: Item): Promise<boolean> {
    return this.db.tx(async q => {
      if (await q.one(`SELECT 1 FROM fulfillments WHERE item_id=$1 AND status <> 'REJECTED'`, [item.id])) return false;
      const c = await q.one<{ id: string; cost_cents: bigint }>(
        `SELECT id, cost_cents FROM vault_codes WHERE (item_id=$1 AND status='RESERVED') OR (variant_id=$2 AND face_minor=$3 AND status='AVAILABLE')
         ORDER BY (item_id=$1) DESC NULLS LAST LIMIT 1 FOR UPDATE SKIP LOCKED`, [item.id, item.variant_id, item.face_minor]);
      if (!c) return false;
      await q.query(`UPDATE vault_codes SET status='SOLD', item_id=$2, reserved_until=NULL WHERE id=$1`, [c.id, item.id]);
      await this.delivered(q, item, c.cost_cents, acc.stock);
      return true;
    });
  }

  private async delivered(q: Q, item: Item, costCents: bigint, from: string): Promise<void> {
    const o = await q.one<{ number: bigint; phone: string; gift_phone: string | null; first_name: string }>(
      'SELECT number, phone, gift_phone, first_name FROM orders WHERE id=$1 FOR UPDATE', [item.order_id]);
    await q.query(`UPDATE order_items SET status='DELIVERED' WHERE id=$1`, [item.id]);
    const lyd = costInLyd(costCents, item.rate_micro);
    const lines: Line[] = [
      { account: acc.orders, ccy: 'LYD', minor: item.price_minor },
      { account: acc.sales, ccy: 'LYD', minor: -item.price_minor },
      // The card cost dollars. fx:position carries the change from dollars to dinars at the order's rate.
      { account: from, ccy: 'USD', minor: -costCents },
      { account: acc.fx, ccy: 'USD', minor: costCents },
      { account: acc.cost, ccy: 'LYD', minor: lyd },
      { account: acc.fx, ccy: 'LYD', minor: -lyd },
    ];
    await post(q, `deliver:${item.id}`, lines);
    await settleOrder(q, item.order_id);
    await notify(q, `ready:${item.order_id}`, o!.phone, 'READY', { order: orderNumber(o!.number), orderId: item.order_id });
    if (o!.gift_phone) await notify(q, `gift:${item.order_id}`, o!.gift_phone, 'GIFT', { from: o!.first_name });
  }

  private giveUp(item: Item): Promise<void> {
    return this.db.tx(async q => {
      const o = await q.one<{ number: bigint; phone: string }>('SELECT number, phone FROM orders WHERE id=$1 FOR UPDATE', [item.order_id]);
      await owedBack(q, item, 'NOT_AVAILABLE');
      await settleOrder(q, item.order_id);
      await notify(q, `refund:${item.id}`, o!.phone, 'REFUND_CHOICE', { order: orderNumber(o!.number), orderId: item.order_id });
    });
  }

  /** Adds a code bought in advance to the local stock. */
  async stockCode(variantId: string, faceMinor: bigint, payload: Record<string, string>, costCents: bigint): Promise<string> {
    const id = randomUUID();
    const s = await this.vault.seal(id, payload);
    await this.db.query('INSERT INTO vault_codes(id, variant_id, face_minor, ciphertext, wrapped_key, fingerprint, cost_cents) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id, variantId, faceMinor, s.ciphertext, s.wrappedKey, s.fingerprint, costCents]);
    return id;
  }
}
