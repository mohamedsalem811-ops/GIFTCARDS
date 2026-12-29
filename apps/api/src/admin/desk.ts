import type {
  AttentionView, AuditView, CustomerView, MethodView, OrderFullView, OrderRowView, OverviewView, Page, PricingView, RefundView, SupplierView,
} from '@leptis/contracts';
import type { EzoneClient } from '@leptis/payments';
import type { CatalogService } from '../catalog.js';
import type { Db, Q } from '../db.js';
import { AppError } from '../errors.js';
import { acc, post } from '../ledger.js';
import { orderNumber } from '../orders.js';
import { rateState } from '../rates.js';
import { audit, getSettings, setSettings, type Settings } from '../settings.js';
import type { LaunchService } from './launch.js';
import { ezoneMethods } from './methods.js';
import type { Staff } from './staff.js';

const PER_PAGE = 25;
const num = (v: bigint | null) => (v === null ? null : Number(v));
const iso = (d: Date | null) => d?.toISOString() ?? null;
const like = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
/** Money owed for orders that need a person: anything flagged, except the supplier being slow for less than the review time. */
export type OrderFilter = 'ALL' | 'ATTENTION' | 'PROCESSING' | 'COMPLETED' | 'UNPAID';
const filters: Record<OrderFilter, string> = {
  ALL: 'true', ATTENTION: 'o.attention IS NOT NULL', PROCESSING: `o.status='PROCESSING'`, COMPLETED: `o.status='COMPLETED'`, UNPAID: `o.status IN ('AWAITING_PAYMENT','EXPIRED')`,
};

interface OrderSql {
  id: string; number: bigint; title: string; image_key: string | null; cards: number; status: string; attention: string | null; total_minor: bigint; refund: string; name: string; created_at: Date;
}
const orderSql = `SELECT o.*, o.first_name || ' ' || o.last_name AS name, i.title, i.image_key, i.cards, (SELECT coalesce(sum(amount_minor),0)::text FROM refunds r WHERE r.order_id=o.id) refund
  FROM orders o JOIN LATERAL (
    SELECT count(*)::int cards, (array_agg(b.name || ' ' || trim_scale(oi.face_minor / 100.0) || ' ' || v.face_ccy ORDER BY oi.id))[1] title, (array_agg(p.image_key ORDER BY oi.id))[1] image_key
    FROM order_items oi JOIN variants v ON v.id=oi.variant_id JOIN products p ON p.id=v.product_id JOIN brands b ON b.id=p.brand_id WHERE oi.order_id=o.id) i ON true`;
const orderRow = (o: OrderSql): OrderRowView => ({
  id: o.id, number: orderNumber(o.number), title: o.title, imageKey: o.image_key, cards: o.cards, status: o.status, attention: o.attention, totalMinor: Number(o.total_minor),
  refundMinor: Number(o.refund), name: o.name, at: o.created_at.toISOString(),
});

interface RefundSql {
  id: string; order_id: string; number: bigint; name: string; phone: string; amount_minor: bigint; reason: string; destination: RefundView['destination']; status: string;
  payment: string | null; approver: string | null; approved_by: string | null; sender: string | null; gateway_ref: string | null; created_at: Date;
}
const refundSql = `SELECT r.*, o.number, o.first_name || ' ' || o.last_name AS name, o.phone, a.name approver, s.name sender,
    (SELECT reference FROM payment_attempts p WHERE (p.id=r.attempt_id OR (r.attempt_id IS NULL AND p.order_id=o.id AND p.status IN ('PAID','PAID_LATE'))) LIMIT 1) payment
  FROM refunds r JOIN orders o ON o.id=r.order_id LEFT JOIN staff a ON a.id=r.approved_by LEFT JOIN staff s ON s.id=r.sent_by`;
const refundView = (r: RefundSql, me: string): RefundView => ({
  id: r.id, orderId: r.order_id, number: orderNumber(r.number), name: r.name, phone: r.phone, amountMinor: Number(r.amount_minor), reason: r.reason,
  step: r.status === 'DONE' ? 'DONE' : r.destination === null ? 'CHOOSE' : r.approved_by ? 'SEND' : 'APPROVE',
  destination: r.destination, payment: r.payment, approvedBy: r.approver, approvedByMe: r.approved_by === me, sentBy: r.sender, gatewayRef: r.gateway_ref, at: r.created_at.toISOString(),
});

export class DeskService {
  constructor(private readonly db: Db, private readonly launch: LaunchService) {}

  // ------------------------------------------------------------ overview

  private async rate(): Promise<OverviewView['rate']> {
    const r = await rateState(this.db);
    const last = await this.db.one<{ m: bigint }>(`SELECT rate_micro m FROM fx_rates WHERE status='APPLIED' ORDER BY id DESC LIMIT 1`);
    return { rateMicro: num(r.rateMicro), lastMicro: num(last?.m ?? null), reason: r.reason, old: r.warnOld, observedAt: iso(r.observedAt) };
  }

  async suppliers(): Promise<SupplierView[]> {
    const rows = await this.db.query<{ code: string; is_enabled: boolean; balance_cents: bigint | null; min_balance_cents: bigint; last_sync_ok_at: Date | null; error: string | null; items: number }>(
      `SELECT s.*, (SELECT error FROM sync_runs r WHERE r.supplier=s.code AND r.finished_at IS NOT NULL ORDER BY id DESC LIMIT 1) error,
              (SELECT count(*)::int FROM supplier_items i WHERE i.supplier=s.code AND i.in_stock) items FROM suppliers s ORDER BY s.priority, s.code`);
    return rows.map(r => ({ code: r.code, isEnabled: r.is_enabled, balanceCents: num(r.balance_cents), minBalanceCents: Number(r.min_balance_cents), lastSyncAt: iso(r.last_sync_ok_at), lastError: r.error, items: r.items }));
  }

  /** The number on the approvals tab: what this person could decide now. */
  async waiting(me: Staff): Promise<number> {
    if (me.role === 'SUPPORT') return 0;
    return (await this.db.one<{ n: number }>(`SELECT count(*)::int n FROM change_requests WHERE status='PENDING' AND requested_by<>$1`, [me.id]))!.n;
  }

  private async attention(broken: string[]): Promise<AttentionView> {
    const n = (await this.db.one<{ fresh: number; costs: number; changes: number; books: number }>(
      `SELECT (SELECT count(*)::int FROM supplier_items WHERE variant_id IS NULL AND in_stock) fresh, (SELECT count(*)::int FROM supplier_items WHERE pending_cost_ratio IS NOT NULL) costs,
              (SELECT count(*)::int FROM change_requests WHERE status='PENDING') changes,
              coalesce((SELECT jsonb_array_length(problems) FROM reconciliations ORDER BY id DESC LIMIT 1),0) books`))!;
    const rate = await this.db.one<{ id: bigint; rate_micro: bigint; status: 'HELD' | 'PAUSED' }>(
      `SELECT id, rate_micro, status FROM fx_rates WHERE status IN ('HELD','PAUSED') AND id > coalesce((SELECT max(id) FROM fx_rates WHERE status='APPLIED'),0) ORDER BY status='PAUSED' DESC, id DESC LIMIT 1`);
    const orders = await this.db.query<{ id: string; number: bigint; attention: string }>('SELECT id, number, attention FROM orders WHERE attention IS NOT NULL ORDER BY number LIMIT 20');
    const refunds = await this.db.query<RefundSql>(`${refundSql} WHERE r.status='PENDING' AND r.destination='GATEWAY' ORDER BY r.created_at LIMIT 20`);
    return {
      newItems: n.fresh, costChanges: n.costs, changes: n.changes, broken, booksProblems: n.books,
      rate: rate && { id: Number(rate.id), rateMicro: Number(rate.rate_micro), status: rate.status },
      orders: orders.map(o => ({ id: o.id, number: orderNumber(o.number), reason: o.attention.split(' ')[0]! })),
      refunds: refunds.map(r => ({ id: r.id, orderId: r.order_id, number: orderNumber(r.number), amountMinor: Number(r.amount_minor), approved: r.approved_by !== null })),
    };
  }

  async overview(): Promise<OverviewView> {
    const [sales, look, launch] = [await getSettings(this.db, 'sales'), await getSettings(this.db, 'look'), await this.launch.view()];
    const today = (await this.db.one<{ s: string; n: number }>(
      `SELECT coalesce(sum(total_minor),0)::text s, count(*)::int n FROM orders WHERE paid_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Tripoli') AT TIME ZONE 'Africa/Tripoli'`))!;
    const down = await this.db.one(`SELECT 1 FROM health WHERE component='ezone' AND down_since IS NOT NULL`);
    return {
      rate: await this.rate(), today: { salesMinor: Number(today.s), orders: today.n, capMinor: sales.storeDailyCapMinor }, suppliers: await this.suppliers(),
      switches: { ezone: sales.ezoneOpen, supplier: sales.supplierOpen, ezoneDown: down !== null },
      attention: await this.attention(launch.launched ? launch.items.filter(i => i.by === 'AUTO' && !i.ok).map(i => i.code) : []),
      orders: (await this.orders('ALL', '', 1)).rows.slice(0, 5),
      launch: { launched: launch.launched, done: launch.items.filter(i => i.ok).length, total: launch.items.length }, look,
    };
  }

  // ------------------------------------------------------------ orders

  async orders(filter: OrderFilter, search: string, page: number): Promise<Page<OrderRowView>> {
    const digits = search.replace(/[^0-9]/g, '');
    const where = `${filters[filter]} AND ($1='' OR ($2<>'' AND (o.number::text=$2 OR (length($2) >= 6 AND o.phone LIKE '%' || $2))) OR o.first_name || ' ' || o.last_name ILIKE $3)`;
    // A phone is stored as +2189…, but people type 09….
    const params = [search, digits.replace(/^(00)?218/, '').replace(/^0+(?=9)/, ''), like(search)];
    const total = (await this.db.one<{ n: number }>(`SELECT count(*)::int n FROM orders o WHERE ${where}`, params))!.n;
    const rows = await this.db.query<OrderSql>(`${orderSql} WHERE ${where} ORDER BY o.number DESC LIMIT ${PER_PAGE} OFFSET $4`, [...params, (page - 1) * PER_PAGE]);
    return { rows: rows.map(orderRow), total, page, pages: Math.max(1, Math.ceil(total / PER_PAGE)) };
  }

  /** Everything about an order except the codes. Staff never see those. */
  async order(id: string, me: string): Promise<OrderFullView> {
    const o = await this.db.one<OrderSql & { phone: string; buyer_id: string; gift_phone: string | null; paid_at: Date | null; rate_micro: bigint; fee_bps: number }>(`${orderSql} WHERE o.id=$1`, [id]);
    if (!o) throw new AppError('NOT_FOUND', 404);
    const items = await this.db.query<{ id: string; name: string; region: string; face_ccy: string; face_minor: bigint; price_minor: bigint; status: string; opened_at: Date | null; opened: number }>(
      `SELECT i.id, b.name, p.region, v.face_ccy, i.face_minor, i.price_minor, i.status, (SELECT min(at) FROM code_reveals c WHERE c.item_id=i.id) opened_at, (SELECT count(*)::int FROM code_reveals c WHERE c.item_id=i.id) opened
       FROM order_items i JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id JOIN brands b ON b.id=p.brand_id WHERE i.order_id=$1 ORDER BY b.name, i.face_minor, i.id`, [id]);
    const tries = await this.db.query<{ item_id: string; supplier: string; status: string; reference: string; cost_cents: bigint | null; reason: string | null; created_at: Date }>(
      'SELECT f.* FROM fulfillments f JOIN order_items i ON i.id=f.item_id WHERE i.order_id=$1 ORDER BY f.created_at', [id]);
    const payments = await this.db.query<{ id: string; reference: string; status: string; amount_minor: bigint; paid_method: string | null; created_at: Date }>(
      'SELECT id, reference, status, amount_minor, paid_method, created_at FROM payment_attempts WHERE order_id=$1 ORDER BY created_at', [id]);
    return {
      ...orderRow(o), phone: o.phone, customerId: o.buyer_id, giftPhone: o.gift_phone, paidAt: iso(o.paid_at), rateMicro: Number(o.rate_micro), feeBps: o.fee_bps,
      items: items.map(i => ({
        id: i.id, name: i.name, region: i.region, currency: i.face_ccy, faceMinor: Number(i.face_minor), priceMinor: Number(i.price_minor), status: i.status, openedAt: iso(i.opened_at), opened: i.opened,
        source: tries.filter(t => t.item_id === i.id).map(t => ({ supplier: t.supplier, status: t.status, reference: t.reference, costCents: num(t.cost_cents), reason: t.reason, at: t.created_at.toISOString() })),
      })),
      payments: payments.map(p => ({ id: p.id, reference: p.reference, status: p.status, amountMinor: Number(p.amount_minor), method: p.paid_method, at: p.created_at.toISOString() })),
      refunds: (await this.db.query<RefundSql>(`${refundSql} WHERE r.order_id=$1 ORDER BY r.created_at`, [id])).map(r => refundView(r, me)),
    };
  }

  /** Asks the supplier again now instead of waiting for the next turn. */
  async askAgain(orderId: string, by: string): Promise<void> {
    // A card that a worker holds right now is due far in the future. Leave it to that worker.
    const r = await this.db.query(`UPDATE order_items SET next_run_at=now() WHERE order_id=$1 AND status='PROCESSING' AND next_run_at < now()+interval '1 hour' AND
      EXISTS (SELECT 1 FROM fulfillments f WHERE f.item_id=order_items.id AND f.status IN ('PROCESSING','UNKNOWN')) RETURNING id`, [orderId]);
    if (!r.length) throw new AppError('NOTHING_TO_DECIDE', 409);
    await audit(this.db, by, 'supplier.ask-again', orderId);
  }

  // ------------------------------------------------------------ refunds

  async refunds(done: boolean, me: string): Promise<RefundView[]> {
    const rows = await this.db.query<RefundSql>(`${refundSql} WHERE r.status=$1 ORDER BY r.destination='GATEWAY' DESC NULLS LAST, r.created_at ${done ? 'DESC' : ''} LIMIT 100`, [done ? 'DONE' : 'PENDING']);
    return rows.map(r => refundView(r, me));
  }

  approveRefund(id: string, by: Staff): Promise<void> {
    return this.db.tx(async q => {
      const r = await q.one<{ amount_minor: bigint }>(
        `UPDATE refunds SET approved_by=$2, approved_at=now() WHERE id=$1 AND status='PENDING' AND destination='GATEWAY' AND approved_by IS NULL RETURNING amount_minor`, [id, by.id]);
      if (!r) throw new AppError('NOTHING_TO_DECIDE', 409);
      await audit(q, by.login, 'refund.approve', id, { amountMinor: Number(r.amount_minor) });
    });
  }

  /** Records that the money went back in Ezone's own panel. The books move only here. */
  sentRefund(id: string, gatewayRef: string, by: Staff): Promise<void> {
    return this.db.tx(async q => {
      const r = await q.one<{ amount_minor: bigint; item_id: string | null; approved_by: string | null }>(`SELECT * FROM refunds WHERE id=$1 AND status='PENDING' AND destination='GATEWAY' FOR UPDATE`, [id]);
      if (!r || !r.approved_by) throw new AppError('NOTHING_TO_DECIDE', 409);
      if (r.approved_by === by.id) throw new AppError('SECOND_PERSON', 403);
      await q.query(`UPDATE refunds SET status='DONE', done_at=now(), sent_by=$2, gateway_ref=$3 WHERE id=$1`, [id, by.id, gatewayRef]);
      if (r.item_id) await q.query(`UPDATE order_items SET status='REFUNDED' WHERE id=$1`, [r.item_id]);
      await post(q, `refund:${id}`, [{ account: acc.refunds, ccy: 'LYD', minor: r.amount_minor }, { account: acc.ezone, ccy: 'LYD', minor: -r.amount_minor }]);
      await audit(q, by.login, 'refund.sent', id, { amountMinor: Number(r.amount_minor), gatewayRef });
    });
  }

  // ------------------------------------------------------------ customers

  async customers(search: string, page: number): Promise<Page<CustomerView>> {
    const digits = search.replace(/[^0-9]/g, '').replace(/^(00)?218/, '').replace(/^0+(?=9)/, '');
    const where = `(c.phone IS NOT NULL OR EXISTS (SELECT 1 FROM orders o WHERE o.buyer_id=c.id)) AND ($1='' OR ($2<>'' AND c.phone LIKE '%' || $2 || '%') OR EXISTS (
      SELECT 1 FROM orders o WHERE o.buyer_id=c.id AND (o.first_name || ' ' || o.last_name ILIKE $3 OR ($2<>'' AND o.phone LIKE '%' || $2 || '%'))))`;
    const params = [search, digits, like(search)];
    const total = (await this.db.one<{ n: number }>(`SELECT count(*)::int n FROM customers c WHERE ${where}`, params))!.n;
    const rows = await this.db.query<{ id: string; phone: string | null; name: string | null; n: number; spent: string; balance: string; is_blocked: boolean; created_at: Date }>(
      `SELECT c.*, l.name, coalesce(l.n,0) n, coalesce(l.spent,'0') spent,
              (SELECT coalesce(-sum(e.minor),0)::text FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id WHERE a.code='liability:balance:' || c.id AND a.ccy='LYD') balance
       FROM customers c LEFT JOIN LATERAL (
         SELECT (array_agg(o.first_name || ' ' || o.last_name ORDER BY o.number DESC))[1] AS name, count(*) FILTER (WHERE o.paid_at IS NOT NULL)::int n,
                coalesce(sum(o.total_minor) FILTER (WHERE o.paid_at IS NOT NULL),0)::text spent FROM orders o WHERE o.buyer_id=c.id) l ON true
       WHERE ${where} ORDER BY c.created_at DESC LIMIT ${PER_PAGE} OFFSET $4`, [...params, (page - 1) * PER_PAGE]);
    return {
      rows: rows.map(r => ({ id: r.id, phone: r.phone, name: r.name, orders: r.n, spentMinor: Number(r.spent), balanceMinor: Number(r.balance), isBlocked: r.is_blocked, since: r.created_at.toISOString() })),
      total, page, pages: Math.max(1, Math.ceil(total / PER_PAGE)),
    };
  }

  setBlocked(id: string, blocked: boolean, by: string): Promise<void> {
    return this.db.tx(async q => {
      if (!(await q.one('UPDATE customers SET is_blocked=$2 WHERE id=$1 RETURNING id', [id, blocked]))) throw new AppError('NOT_FOUND', 404);
      await audit(q, by, blocked ? 'customer.block' : 'customer.unblock', id);
    });
  }

  // ------------------------------------------------------------ stop buttons and methods

  flip(target: string, open: boolean, by: string): Promise<void> {
    return this.db.tx(async q => {
      if (target === 'ezone') await setSettings(q, 'sales', { ezoneOpen: open }, by);
      else if (target === 'supplier') await setSettings(q, 'sales', { supplierOpen: open }, by);
      else {
        const code = target.replace(/^supplier:/, '');
        if (!(await q.one('UPDATE suppliers SET is_enabled=$2 WHERE code=$1 RETURNING code', [code, open]))) throw new AppError('NOT_FOUND', 404);
      }
      await audit(q, by, 'switch', target, { open });
    });
  }

  methods(q: Q = this.db): Promise<MethodView[]> {
    return q.query('SELECT code, name_ar name, logo_key logo, fee_bps "feeBps", is_enabled "isEnabled" FROM payment_methods ORDER BY sort, gateway_method_id');
  }

  setMethod(code: string, isEnabled: boolean, by: string): Promise<void> {
    return this.db.tx(async q => {
      const m = await q.one<{ fee_bps: number | null }>('SELECT fee_bps FROM payment_methods WHERE code=$1 FOR UPDATE', [code]);
      if (!m) throw new AppError('NOT_FOUND', 404);
      if (isEnabled && m.fee_bps === null) throw new AppError('NO_FEE', 409);
      await q.query('UPDATE payment_methods SET is_enabled=$2 WHERE code=$1', [code, isEnabled]);
      await audit(q, by, 'method.switch', code, { isEnabled });
    });
  }

  orderMethods(codes: string[], by: string): Promise<void> {
    return this.db.tx(async q => {
      const before = (await this.methods(q)).map(m => m.code);
      if (codes.length !== before.length || new Set(codes).size !== codes.length || codes.some(c => !before.includes(c))) throw new AppError('INVALID', 422);
      await q.query('UPDATE payment_methods m SET sort=x.n FROM unnest($1::text[]) WITH ORDINALITY x(code, n) WHERE x.code=m.code', [codes]);
      await audit(q, by, 'method.order', null, { before, after: codes });
    });
  }

  /** Adds Ezone's methods that we have a logo for. They start switched off, without a fee. */
  async fetchMethods(ezone: EzoneClient, by: string): Promise<{ added: number; unknown: string[] }> {
    const theirs = await ezone.methods().catch(() => { throw new AppError('EZONE_NO_ANSWER', 503); });
    const ours = new Map(ezoneMethods.map(([id, logo, name], n) => [id, { logo, name, n }]));
    let added = 0;
    for (const m of theirs) {
      const known = ours.get(m.id);
      if (!known) continue;
      added += (await this.db.query(
        `INSERT INTO payment_methods(code, gateway, gateway_method_id, name_ar, logo_key, sort) VALUES($1,'EZONE',$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING code`, [`ezone-${m.id}`, m.id, known.name, known.logo, known.n])).length;
    }
    if (added) await audit(this.db, by, 'method.fetch', null, { added });
    return { added, unknown: theirs.filter(m => !ours.has(m.id)).map(m => m.name) };
  }

  setMinBalance(code: string, cents: number, by: string): Promise<void> {
    return this.db.tx(async q => {
      const before = await q.one<{ min_balance_cents: bigint }>('SELECT min_balance_cents FROM suppliers WHERE code=$1 FOR UPDATE', [code]);
      if (!before) throw new AppError('NOT_FOUND', 404);
      await q.query('UPDATE suppliers SET min_balance_cents=$2 WHERE code=$1', [code, cents]);
      await audit(q, by, 'supplier.min-balance', code, { before: Number(before.min_balance_cents), after: cents });
    });
  }

  setLook(look: Settings<'look'>, by: string): Promise<unknown> {
    return this.db.tx(q => setSettings(q, 'look', look, by));
  }
  setContacts(patch: { testPhones?: string[]; alertPhone?: string | null }, by: string): Promise<unknown> {
    return this.db.tx(q => setSettings(q, 'sales', patch, by));
  }

  // ------------------------------------------------------------ prices and log

  async pricing(catalog: CatalogService): Promise<PricingView> {
    const [settings, s] = [await getSettings(this.db, 'pricing'), await getSettings(this.db, 'sales')];
    const history = await this.db.query<{ id: bigint; source: string; rate_micro: bigint; status: string; decided_by: string | null; observed_at: Date }>('SELECT * FROM fx_rates ORDER BY id DESC LIMIT 12');
    return {
      settings, limits: { storeDailyCapMinor: s.storeDailyCapMinor, guestDailyLimitMinor: s.guestDailyLimitMinor, verifiedDailyLimitMinor: s.verifiedDailyLimitMinor }, rate: await this.rate(),
      history: history.map(h => ({ id: Number(h.id), source: h.source, rateMicro: Number(h.rate_micro), status: h.status, by: h.decided_by, at: h.observed_at.toISOString() })),
      categories: await this.db.query('SELECT code, name_ar name, margin_bps "marginBps" FROM categories ORDER BY sort'),
      ownMargins: await this.db.query('SELECT p.id, b.name, p.region, p.margin_bps "marginBps" FROM products p JOIN brands b ON b.id=p.brand_id WHERE p.margin_bps IS NOT NULL ORDER BY b.name'),
      methods: await this.methods(), prices: await catalog.sample(this.db),
      pending: (await this.db.query<{ k: string }>(`SELECT kind || ':' || target k FROM change_requests WHERE status='PENDING'`)).map(r => r.k),
    };
  }

  async log(page: number, actor: string): Promise<Page<AuditView>> {
    const total = (await this.db.one<{ n: number }>(`SELECT count(*)::int n FROM audit_log WHERE $1='' OR actor=$1`, [actor]))!.n;
    const rows = await this.db.query<{ id: bigint; actor: string; action: string; target: string | null; about: string | null; data: Record<string, unknown>; at: Date }>(
      // The log keeps ids. Names are looked up when it is read, so they are never frozen in it.
      `SELECT l.*, CASE
          WHEN l.action LIKE 'refund.%' OR l.target LIKE 'WRONG_AMOUNT:%' OR l.target LIKE 'SUPPLIER_REFUSED:%' OR l.action IN ('payment.wrong-amount','supplier.refused','supplier.ask-again') THEN
            (SELECT 'LC-' || o.number FROM orders o WHERE o.id = COALESCE(
              (SELECT order_id FROM refunds WHERE id=k.id), (SELECT order_id FROM payment_attempts WHERE id=k.id), (SELECT order_id FROM order_items WHERE id=k.id), k.id))
          WHEN l.action LIKE 'customer.%' THEN (SELECT COALESCE(c.phone, (SELECT o.first_name || ' ' || o.last_name FROM orders o WHERE o.buyer_id=c.id ORDER BY o.number DESC LIMIT 1)) FROM customers c WHERE c.id=k.id)
          WHEN l.action = 'margin.product' OR l.target LIKE 'PRODUCT_MARGIN:%' THEN (SELECT b.name || ' ' || p.region FROM products p JOIN brands b ON b.id=p.brand_id WHERE p.id=k.id)
          WHEN l.action = 'margin.category' OR l.target LIKE 'CATEGORY_MARGIN:%' THEN (SELECT name_ar FROM categories WHERE code=split_part(l.target, ':', 2) OR code=l.target)
          WHEN l.action LIKE 'method.%' OR l.target LIKE 'FEE:%' THEN (SELECT name_ar FROM payment_methods WHERE code=split_part(l.target, ':', 2) OR code=l.target)
        END about
       FROM (SELECT * FROM audit_log WHERE $1='' OR actor=$1 ORDER BY id DESC LIMIT 50 OFFSET $2) l
       LEFT JOIN LATERAL (SELECT substring(l.target FROM '[0-9a-f]{8}-[0-9a-f-]{27}$')::uuid id) k ON true ORDER BY l.id DESC`, [actor, (page - 1) * 50]);
    return { rows: rows.map(r => ({ ...r, id: Number(r.id), at: r.at.toISOString() })), total, page, pages: Math.max(1, Math.ceil(total / 50)) };
  }
}
