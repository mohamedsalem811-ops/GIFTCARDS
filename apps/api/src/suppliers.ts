import type { Supplier, SupplierItem } from '@leptis/suppliers';
import type { Db } from './db.js';
import { AppError } from './errors.js';
import { audit, getSettings } from './settings.js';

export class SuppliersService {
  private readonly byCode: Map<string, Supplier>;

  constructor(private readonly db: Db, suppliers: Supplier[]) {
    this.byCode = new Map(suppliers.map(s => [s.code, s]));
  }

  get(code: string): Supplier | undefined {
    return this.byCode.get(code);
  }

  async syncAll(): Promise<void> {
    for (const code of this.byCode.keys()) await this.sync(code);
  }

  /** Copies the supplier's catalogue. A bad or partial reply changes nothing. */
  async sync(code: string): Promise<{ ok: boolean; seen: number; error?: string }> {
    const supplier = this.byCode.get(code);
    if (!supplier) throw new Error(`unknown supplier ${code}`);
    await this.db.query('INSERT INTO suppliers(code) VALUES($1) ON CONFLICT DO NOTHING', [code]);
    const run = await this.db.one<{ id: bigint }>('INSERT INTO sync_runs(supplier) VALUES($1) RETURNING id', [code]);
    const items = new Map<string, SupplierItem>();
    try {
      for await (const i of supplier.listCatalog()) items.set(i.sku, i);
      const balance = await supplier.balance();
      const known = await this.db.one<{ n: number }>('SELECT count(*)::int n FROM supplier_items WHERE supplier=$1 AND in_stock', [code]);
      if (items.size === 0) throw new Error('empty catalogue');
      if (known!.n >= 10 && items.size * 2 < known!.n) throw new Error(`catalogue shrank from ${known!.n} to ${items.size}`);
      await this.store(code, [...items.values()], balance.currency === 'USD' ? balance.minor : null);
      await this.db.query('UPDATE sync_runs SET finished_at=now(), items_seen=$2 WHERE id=$1', [run!.id, items.size]);
      return { ok: true, seen: items.size };
    } catch (e) {
      const error = (e as Error).message;
      await this.db.query('UPDATE sync_runs SET finished_at=now(), items_seen=$2, error=$3 WHERE id=$1', [run!.id, items.size, error]);
      return { ok: false, seen: items.size, error };
    }
  }

  private async store(code: string, items: SupplierItem[], balance: bigint | null): Promise<void> {
    const { maxCostDropBps } = await getSettings(this.db, 'pricing');
    await this.db.tx(async q => {
      await q.query('SELECT 1 FROM suppliers WHERE code=$1 FOR UPDATE', [code]);
      const old = new Map((await q.query<{ sku: string; cost_ratio: string | null }>(
        'SELECT sku, cost_ratio FROM supplier_items WHERE supplier=$1', [code])).map(r => [r.sku, r.cost_ratio]));
      for (const i of items) {
        const before = old.get(i.sku) ?? null;
        let cost: string | null = before;
        let pending: string | null = null;
        if (i.costRatio !== undefined) {
          const next = Number(i.costRatio);
          // A dollar of face value costs a bit less, or a bit more, than a dollar. Anything else is bad data.
          const absurd = !(next > 0) || (i.currency === 'USD' && (next < 0.3 || next > 1.5));
          const dropped = before !== null && next < Number(before) * (1 - maxCostDropBps / 10000);
          if (absurd || dropped) pending = next > 0 ? i.costRatio : null;
          else cost = i.costRatio;
          if (absurd && before === null) cost = null;
        }
        await q.query(
          `INSERT INTO supplier_items(supplier, sku, name, face_ccy, min_minor, max_minor, cost_ratio, pending_cost_ratio, in_stock, raw)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (supplier, sku) DO UPDATE SET name=EXCLUDED.name, cost_ratio=EXCLUDED.cost_ratio,
             pending_cost_ratio=EXCLUDED.pending_cost_ratio, in_stock=EXCLUDED.in_stock, raw=EXCLUDED.raw, seen_at=now(),
             face_ccy=EXCLUDED.face_ccy, min_minor=EXCLUDED.min_minor, max_minor=EXCLUDED.max_minor,
             -- A different card under the same SKU must be mapped again by a person.
             variant_id=CASE WHEN (supplier_items.face_ccy, supplier_items.min_minor, supplier_items.max_minor)
                               IS DISTINCT FROM (EXCLUDED.face_ccy, EXCLUDED.min_minor, EXCLUDED.max_minor) THEN NULL
                        ELSE supplier_items.variant_id END`,
          [code, i.sku, i.name, i.currency, i.minFaceMinor, i.maxFaceMinor, cost, pending, i.inStock ?? true,
            JSON.stringify(i, (_, v) => (typeof v === 'bigint' ? v.toString() : v))],
        );
      }
      await q.query('UPDATE supplier_items SET in_stock=false WHERE supplier=$1 AND NOT (sku = ANY($2))', [code, items.map(i => i.sku)]);
      await q.query('UPDATE suppliers SET last_sync_ok_at=now(), balance_cents=coalesce($2, balance_cents) WHERE code=$1', [code, balance]);
    });
  }

  /** Links a supplier's card to ours. The value and currency must match. */
  map(supplier: string, sku: string, variantId: string, by: string): Promise<void> {
    return this.db.tx(async q => {
      const ok = await q.one(
        `UPDATE supplier_items si SET variant_id=v.id FROM variants v
         WHERE si.supplier=$1 AND si.sku=$2 AND v.id=$3 AND v.face_ccy=si.face_ccy AND v.min_minor>=si.min_minor AND v.max_minor<=si.max_minor
         RETURNING si.sku`, [supplier, sku, variantId]);
      if (!ok) throw new AppError('MAPPING_MISMATCH', 409);
      await audit(q, by, 'supplier.map', `${supplier}/${sku}`, { variantId });
    });
  }

  /** `costRatio` is what the person saw, so that a newer value is not approved by mistake. */
  approveCost(supplier: string, sku: string, costRatio: string, by: string): Promise<void> {
    return this.db.tx(async q => {
      const r = await q.one<{ cost_ratio: string }>(
        `UPDATE supplier_items SET cost_ratio=pending_cost_ratio, pending_cost_ratio=NULL
         WHERE supplier=$1 AND sku=$2 AND pending_cost_ratio=$3::numeric RETURNING cost_ratio`, [supplier, sku, costRatio]);
      if (!r) throw new AppError('NOTHING_TO_APPROVE', 409);
      await audit(q, by, 'supplier.cost', `${supplier}/${sku}`, { costRatio: r.cost_ratio });
    });
  }
}
