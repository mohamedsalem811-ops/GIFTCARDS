import type { ChangeKind, ChangeView, PriceRow } from '@leptis/contracts';
import { z } from 'zod';
import type { CatalogService } from '../catalog.js';
import { type Db, isUnique, type Q } from '../db.js';
import { AppError } from '../errors.js';
import { supplierRefused } from '../fulfillment.js';
import { settleReview } from '../payments.js';
import { setRate } from '../rates.js';
import { audit, getSettings, setSettings, type Settings } from '../settings.js';
import type { Staff } from './staff.js';

const margin = z.number().int().min(0).max(5000);
const minor = z.number().int().positive().max(1_000_000_000_000);
type Values = Record<string, unknown>;

interface Kind<P> {
  schema: z.ZodType<P>;
  /** Two open changes to the same target would hide each other, so only one is allowed. */
  target(p: P): string;
  /** The values this change replaces. They must still be the same when it is approved. */
  read(q: Q, p: P): Promise<Values>;
  apply(q: Q, p: P, by: string): Promise<void>;
  about?(q: Q, p: P): Promise<string | null>;
  /** Changes what customers pay. */
  prices?: boolean;
  maxAgeHours: number;
}
const kind = <P>(k: Kind<P>) => k as Kind<unknown>;
const pick = (from: object, keys: string[]): Values => Object.fromEntries(keys.map(k => [k, (from as Values)[k] ?? null]));
const notEmpty = (o: object) => Object.values(o).some(v => v !== undefined);

/** The only list of decisions that need two people. */
const kinds: Record<ChangeKind, Kind<unknown>> = {
  PRICING: kind({
    schema: z.strictObject({
      marginBps: margin, bufferBps: z.number().int().min(0).max(2000), maxDropBps: z.number().int().min(10).max(2000), maxRiseBps: z.number().int().min(10).max(3000),
      warnAfterHours: z.number().int().min(1).max(72), stopAfterHours: z.number().int().min(1).max(96), maxCostDropBps: z.number().int().min(100).max(5000),
      priceHoldMinutes: z.number().int().min(5).max(60),
    }).partial().refine(notEmpty),
    target: () => 'pricing',
    read: async (q, p) => pick(await getSettings(q, 'pricing'), Object.keys(p)),
    apply: async (q, p, by) => {
      const s = await setSettings(q, 'pricing', p as Partial<Settings<'pricing'>>, by);
      if (s.stopAfterHours < s.warnAfterHours) throw new AppError('STOP_BEFORE_WARN', 422);
    },
    prices: true, maxAgeHours: 72,
  }),
  LIMITS: kind({
    schema: z.strictObject({ storeDailyCapMinor: minor.nullable(), guestDailyLimitMinor: minor.nullable(), verifiedDailyLimitMinor: minor.nullable() }).partial().refine(notEmpty),
    target: () => 'limits',
    read: async (q, p) => pick(await getSettings(q, 'sales'), Object.keys(p)),
    apply: async (q, p, by) => void (await setSettings(q, 'sales', p, by)),
    maxAgeHours: 72,
  }),
  CATEGORY_MARGIN: kind({
    schema: z.strictObject({ code: z.string().max(30), marginBps: margin.nullable() }),
    target: p => p.code,
    read: async (q, p) => found(await q.one('SELECT margin_bps "marginBps" FROM categories WHERE code=$1', [p.code])),
    apply: async (q, p, by) => {
      await q.query('UPDATE categories SET margin_bps=$2 WHERE code=$1', [p.code, p.marginBps]);
      await audit(q, by, 'margin.category', p.code, { marginBps: p.marginBps });
    },
    about: async (q, p) => (await q.one<{ n: string }>('SELECT name_ar n FROM categories WHERE code=$1', [p.code]))?.n ?? null,
    prices: true, maxAgeHours: 72,
  }),
  PRODUCT_MARGIN: kind({
    schema: z.strictObject({ productId: z.uuid(), marginBps: margin.nullable() }),
    target: p => p.productId,
    read: async (q, p) => found(await q.one('SELECT margin_bps "marginBps" FROM products WHERE id=$1', [p.productId])),
    apply: async (q, p, by) => {
      await q.query('UPDATE products SET margin_bps=$2 WHERE id=$1', [p.productId, p.marginBps]);
      await audit(q, by, 'margin.product', p.productId, { marginBps: p.marginBps });
    },
    about: async (q, p) => (await q.one<{ n: string }>(`SELECT b.name || ' ' || p.region n FROM products p JOIN brands b ON b.id=p.brand_id WHERE p.id=$1`, [p.productId]))?.n ?? null,
    prices: true, maxAgeHours: 72,
  }),
  FEE: kind({
    schema: z.strictObject({ code: z.string().max(40), feeBps: z.number().int().min(0).max(2000) }),
    target: p => p.code,
    read: async (q, p) => found(await q.one('SELECT fee_bps "feeBps" FROM payment_methods WHERE code=$1', [p.code])),
    apply: async (q, p, by) => {
      await q.query('UPDATE payment_methods SET fee_bps=$2 WHERE code=$1', [p.code, p.feeBps]);
      await audit(q, by, 'method.fee', p.code, { feeBps: p.feeBps });
    },
    about: async (q, p) => (await q.one<{ n: string }>('SELECT name_ar n FROM payment_methods WHERE code=$1', [p.code]))?.n ?? null,
    prices: true, maxAgeHours: 72,
  }),
  /** A rate outside the automatic limits. It gets old quickly. */
  RATE: kind({
    schema: z.strictObject({ rateMicro: z.number().int().min(1_000_000).max(100_000_000) }),
    target: () => 'rate',
    read: async () => ({}), // the market moves by itself, so a small move in between is no reason to refuse
    apply: (q, p, by) => setRate(q, BigInt(p.rateMicro), by),
    prices: true, maxAgeHours: 3,
  }),
  WRONG_AMOUNT: kind({
    schema: z.strictObject({ attemptId: z.uuid(), receivedMinor: z.number().int().min(0).max(1_000_000_000) }),
    target: p => p.attemptId,
    read: async (q, p) => found(await q.one('SELECT status FROM payment_attempts WHERE id=$1', [p.attemptId])),
    apply: async (q, p, by) => {
      await settleReview(q, p.attemptId, BigInt(p.receivedMinor));
      await audit(q, by, 'payment.wrong-amount', p.attemptId, { receivedMinor: p.receivedMinor });
    },
    about: async (q, p) => (await q.one<{ n: string }>('SELECT reference n FROM payment_attempts WHERE id=$1', [p.attemptId]))?.n ?? null,
    maxAgeHours: 72,
  }),
  SUPPLIER_REFUSED: kind({
    schema: z.strictObject({ itemId: z.uuid() }),
    target: p => p.itemId,
    read: async (q, p) => found(await q.one(`SELECT reference, supplier FROM fulfillments WHERE item_id=$1 AND status IN ('SENT','PROCESSING','UNKNOWN')`, [p.itemId])),
    apply: async (q, p, by) => {
      await supplierRefused(q, p.itemId);
      await audit(q, by, 'supplier.refused', p.itemId);
    },
    about: async (q, p) => (await q.one<{ n: string }>(`SELECT 'LC-' || o.number n FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.id=$1`, [p.itemId]))?.n ?? null,
    maxAgeHours: 72,
  }),
};

function found(row: Values | null): Values {
  if (!row) throw new AppError('NOT_FOUND', 404);
  return row;
}

class Undo<T> { constructor(readonly value: T) {} }
interface Row {
  id: bigint; kind: ChangeKind; target: string; payload: unknown; before: Values; after: Values; note: string | null; status: ChangeView['status'];
  requested_by: string; requested_at: Date; decided_at: Date | null; by: string; decided: string | null;
}

export class ChangesService {
  constructor(private readonly db: Db, private readonly catalog: CatalogService) {}

  /** Makes the change for real, looks at the result, then undoes it. So a preview can never differ from what approval does. */
  private async tryOut(k: Kind<unknown>, p: unknown): Promise<{ before: Values; prices: ChangeView['prices'] }> {
    try {
      await this.db.tx(async q => {
        const prices = async (): Promise<PriceRow[]> => (k.prices ? this.catalog.sample(q) : []);
        const [before, old] = [await k.read(q, p), await prices()];
        await k.apply(q, p, 'preview');
        throw new Undo({ before, prices: k.prices ? { before: old, after: await prices() } : null });
      });
    } catch (e) {
      if (e instanceof Undo) return e.value;
      throw e;
    }
    throw new Error('unreachable');
  }

  private parse(name: ChangeKind, payload: unknown): [Kind<unknown>, unknown] {
    const k = kinds[name];
    const r = k.schema.safeParse(payload);
    if (!r.success) throw new AppError('INVALID', 422, r.error.issues.map(i => ({ field: i.path.join('.'), problem: i.message })));
    return [k, r.data];
  }

  async preview(name: ChangeKind, payload: unknown): Promise<ChangeView['prices']> {
    const [k, p] = this.parse(name, payload);
    return (await this.tryOut(k, p)).prices;
  }

  async request(name: ChangeKind, payload: unknown, note: string | null, by: Staff): Promise<{ id: number }> {
    const [k, p] = this.parse(name, payload);
    const { before } = await this.tryOut(k, p);
    const after = wanted(p);
    if (Object.keys(before).length && Object.keys(before).every(key => key in after && before[key] === after[key])) throw new AppError('NOTHING_TO_CHANGE', 409);
    try {
      return await this.db.tx(async q => {
        const r = await q.one<{ id: bigint }>(
          'INSERT INTO change_requests(kind, target, payload, before, after, note, requested_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
          [name, k.target(p), JSON.stringify(p), JSON.stringify(before), JSON.stringify(after), note, by.id]);
        await audit(q, by.login, 'change.request', `${name}:${k.target(p)}`, { before, after, note });
        return { id: Number(r!.id) };
      });
    } catch (e) {
      throw isUnique(e, 'one_open_change') ? new AppError('CHANGE_PENDING', 409) : e;
    }
  }

  /** The person who asked may take it back, but only someone else can approve it. */
  decide(id: number, approve: boolean, by: Staff): Promise<void> {
    return this.db.tx(async q => {
      const c = await q.one<Row & { hours: number }>(`SELECT *, extract(epoch FROM now()-requested_at)::float8/3600 hours FROM change_requests WHERE id=$1 FOR UPDATE`, [id]);
      if (!c) throw new AppError('NOT_FOUND', 404);
      if (c.status !== 'PENDING') throw new AppError('ALREADY_DECIDED', 409);
      if (approve) {
        if (c.requested_by === by.id) throw new AppError('SECOND_PERSON', 403);
        const k = kinds[c.kind];
        const p = k.schema.parse(c.payload);
        if (c.hours > k.maxAgeHours) throw new AppError('CHANGE_TOO_OLD', 409);
        const same = await q.one('SELECT 1 WHERE $1::jsonb = $2::jsonb', [JSON.stringify(await k.read(q, p)), JSON.stringify(c.before)]);
        if (!same) throw new AppError('CHANGE_STALE', 409);
        await k.apply(q, p, by.login);
      }
      await q.query('UPDATE change_requests SET status=$2, decided_by=$3, decided_at=now() WHERE id=$1', [id, approve ? 'APPROVED' : 'REJECTED', by.id]);
      await audit(q, by.login, approve ? 'change.approve' : 'change.reject', `${c.kind}:${c.target}`, { id: Number(id) });
    });
  }

  async list(me: Staff): Promise<ChangeView[]> {
    const rows = await this.db.query<Row>(
      `SELECT c.*, r.name by, d.name decided FROM change_requests c JOIN staff r ON r.id=c.requested_by LEFT JOIN staff d ON d.id=c.decided_by
       WHERE c.status='PENDING' OR c.id > (SELECT coalesce(max(id),0)-40 FROM change_requests) ORDER BY c.status='PENDING' DESC, c.id DESC`);
    const out: ChangeView[] = [];
    for (const c of rows) {
      const k = kinds[c.kind];
      const p = k.schema.safeParse(c.payload);
      const open = c.status === 'PENDING' && p.success;
      out.push({
        id: Number(c.id), kind: c.kind, about: p.success ? ((await k.about?.(this.db, p.data)) ?? null) : null, before: c.before, after: c.after, note: c.note, status: c.status,
        by: c.by, at: c.requested_at.toISOString(), decidedBy: c.decided, decidedAt: c.decided_at?.toISOString() ?? null, mine: c.requested_by === me.id,
        prices: open && k.prices ? await this.tryOut(k, p.data).then(r => r.prices, () => null) : null,
      });
    }
    return out;
  }
}

/** The new values, without the part that says what they belong to. */
function wanted(p: unknown): Values {
  const { code: _c, productId: _p, attemptId: _a, itemId: _i, ...rest } = p as Values;
  return rest;
}
