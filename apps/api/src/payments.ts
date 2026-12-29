import { evaluateLink, EzoneClient, EzoneError, ezoneSignatureOk, includedMethods, type PaymentLink } from '@leptis/payments';
import type { BalanceView, PaymentMethodsView, PaymentView } from '@leptis/contracts';
import type { Session } from './auth.js';
import type { CatalogService } from './catalog.js';
import type { Config } from './config.js';
import type { Db, Q } from './db.js';
import { AppError } from './errors.js';
import { acc, balanceOf, post } from './ledger.js';
import { type OrderRow, orderNumber, owedBack, releaseLocal, reserveLocal, settleOrder } from './orders.js';
import { feeOf } from './pricing.js';
import { audit, getSettings } from './settings.js';

interface Attempt {
  id: string;
  order_id: string;
  reference: string;
  link_id: bigint | null;
  link_url: string | null;
  creating_until: Date | null;
  create_tried: boolean;
  expires_at: Date;
  amount_minor: bigint;
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED' | 'PAID_LATE' | 'PAID_DUPLICATE' | 'REVIEW';
  paid_method: string | null;
  checks: number;
}

/** A customer who opened the page just before the deadline may still be paying. */
const GRACE_MS = 3 * 60_000;
/** Do not send someone to a page that is about to close. */
const MIN_LEFT_MS = 60_000;
/** After expiry keep looking for late payments: minutes after each check. */
const LATE_CHECKS_MIN = [5, 30, 120, 720, 1440];
const DOWN_AFTER = 3;
const sleep = (ms: number) => new Promise(ok => setTimeout(ok, ms));

export class PaymentsService {
  constructor(
    private readonly db: Db,
    private readonly ezone: EzoneClient,
    private readonly catalog: CatalogService,
    private readonly config: Config,
  ) {}

  // ------------------------------------------------------------ what the checkout shows

  async methods(): Promise<PaymentMethodsView> {
    const sales = await getSettings(this.db, 'sales');
    const down = await this.db.one(`SELECT 1 FROM health WHERE component='ezone' AND down_since IS NOT NULL`);
    const rows = await this.db.query<{ logo_key: string; name_ar: string }>(
      `SELECT DISTINCT ON (logo_key) logo_key, name_ar, sort FROM payment_methods WHERE is_enabled AND currency='LYD' ORDER BY logo_key, sort`);
    rows.sort((a: any, b: any) => a.sort - b.sort);
    return { ezone: { available: sales.ezoneOpen && !down && rows.length > 0, logos: rows.map(r => ({ key: r.logo_key, name: r.name_ar })) } };
  }

  private async offered(q: Q): Promise<number[]> {
    const rows = await q.query<{ gateway_method_id: number; currency: string; fee_bps: number; is_enabled: boolean }>(
      'SELECT gateway_method_id, currency, fee_bps, is_enabled FROM payment_methods ORDER BY sort');
    try {
      return includedMethods(rows.map(r => ({ gatewayMethodId: r.gateway_method_id, currency: r.currency, feeBps: r.fee_bps, isEnabled: r.is_enabled })));
    } catch {
      throw new AppError('PAYMENT_UNAVAILABLE', 503);
    }
  }

  // ------------------------------------------------------------ gateway health

  private async ezoneCall<T>(fn: () => Promise<T>): Promise<T> {
    try {
      const out = await fn();
      await this.db.query(`UPDATE health SET failures=0, down_since=NULL, last_error=NULL, updated_at=now() WHERE component='ezone' AND (failures>0 OR down_since IS NOT NULL)`);
      return out;
    } catch (e) {
      if (e instanceof EzoneError && e.kind !== 'REJECTED') {
        await this.db.query(
          `INSERT INTO health(component, failures, last_error) VALUES('ezone',1,$1)
           ON CONFLICT (component) DO UPDATE SET failures=health.failures+1, last_error=$1, updated_at=now(),
             down_since=CASE WHEN health.failures+1 >= $2 THEN coalesce(health.down_since, now()) ELSE health.down_since END`, [e.message, DOWN_AFTER]);
      }
      throw e;
    }
  }

  /** Called on a timer while Ezone is marked down, to reopen payments by itself. */
  async probe(): Promise<void> {
    if (await this.db.one(`SELECT 1 FROM health WHERE component='ezone' AND down_since IS NOT NULL`)) {
      await this.ezoneCall(() => this.ezone.methods()).catch(() => {});
    }
  }

  // ------------------------------------------------------------ paying with Ezone

  /** Returns the payment page address. Pressing pay many times returns the same page. */
  async startEzone(session: Session, orderId: string): Promise<{ url: string; paymentId: string }> {
    const giveUp = Date.now() + 14_000;
    while (Date.now() < giveUp) {
      const step = await this.claim(session, orderId);
      if ('ready' in step) return step.ready;
      if ('wait' in step) { await sleep(150); continue; }
      if ('close' in step) {
        const r = await this.confirm(step.close).catch(() => { throw new AppError('PAYMENT_UNAVAILABLE', 503); });
        if (r === 'PENDING') await this.close(step.close);
        continue;
      }
      return this.create(step.create, step.order);
    }
    throw new AppError('PAYMENT_BUSY', 503);
  }

  private claim(session: Session, orderId: string): Promise<{ ready: { url: string; paymentId: string } } | { wait: true } | { close: string } | { create: Attempt; order: OrderRow }> {
    return this.db.tx(async q => {
      const order = await q.one<OrderRow>('SELECT * FROM orders WHERE id=$1 AND buyer_id=$2 FOR UPDATE', [orderId, session.customerId]);
      if (!order) throw new AppError('NOT_FOUND', 404);
      if (order.status === 'NEEDS_REVIEW') throw new AppError('ORDER_IN_REVIEW', 409);
      if (order.paid_at) throw new AppError('ALREADY_PAID', 409);

      const a = await q.one<Attempt>(`SELECT * FROM payment_attempts WHERE order_id=$1 AND status='PENDING'`, [orderId]);
      if (a) {
        const left = a.expires_at.getTime() - Date.now();
        if (a.link_url && left > MIN_LEFT_MS) return { ready: { url: a.link_url, paymentId: a.id } };
        if (a.creating_until && a.creating_until.getTime() > Date.now()) return { wait: true };
        if (left <= MIN_LEFT_MS) return { close: a.id };
        await q.query(`UPDATE payment_attempts SET creating_until=now()+interval '30 seconds' WHERE id=$1`, [a.id]);
        return { create: a, order };
      }

      const sales = await getSettings(q, 'sales');
      const down = await q.one(`SELECT 1 FROM health WHERE component='ezone' AND down_since IS NOT NULL`);
      if (!sales.ezoneOpen || down) throw new AppError('PAYMENT_UNAVAILABLE', 503);
      const offered = await this.offered(q);
      const expires = await this.holdPrice(q, order);
      const n = await q.one<{ n: number }>('SELECT count(*)::int n FROM payment_attempts WHERE order_id=$1', [orderId]);
      const created = await q.one<Attempt>(
        `INSERT INTO payment_attempts(order_id, gateway, offered_methods, reference, expires_at, amount_minor, creating_until)
         VALUES($1,'EZONE',$2,$3,$4,$5, now()+interval '30 seconds') RETURNING *`,
        [orderId, offered, `${orderNumber(order.number)}-${n!.n + 1}`, expires, order.total_minor]);
      return { create: created!, order };
    });
  }

  /** Keeps the price while it lasts. After that, extends it only if today's price is the same. */
  private async holdPrice(q: Q, order: OrderRow): Promise<Date> {
    if (order.status === 'AWAITING_PAYMENT' && order.price_expires.getTime() - Date.now() > 2 * MIN_LEFT_MS) return order.price_expires;
    const lines = await q.query<{ variant_id: string; face_minor: bigint; n: number; price: bigint }>(
      'SELECT variant_id, face_minor, count(*)::int n, min(price_minor) price FROM order_items WHERE order_id=$1 GROUP BY 1,2', [order.id]);
    const now = await this.catalog.quote(q, lines.map(l => ({ variantId: l.variant_id, faceMinor: l.face_minor, quantity: l.n })));
    if (now.totalMinor !== order.total_minor) throw new AppError('PRICE_CHANGED', 409, { totalMinor: Number(now.totalMinor) });
    const r = await q.one<{ price_expires: Date }>(
      `UPDATE orders SET status='AWAITING_PAYMENT', price_expires=now()+make_interval(mins => $2), fee_bps=$3, rate_micro=$4 WHERE id=$1 RETURNING price_expires`,
      [order.id, now.context.pricing.priceHoldMinutes, now.context.feeBps, now.context.rate.rateMicro]);
    await reserveLocal(q, order.id, r!.price_expires);
    return r!.price_expires;
  }

  private async create(a: Attempt, order: OrderRow): Promise<{ url: string; paymentId: string }> {
    try {
      const link = await this.ezoneCall(async () => {
        // If an earlier try may have reached Ezone, look for its link before making another.
        if (a.create_tried) {
          const old = await this.ezone.findLink(a.reference, a.amount_minor);
          if (old) return old;
        }
        await this.db.query('UPDATE payment_attempts SET create_tried=true WHERE id=$1', [a.id]);
        const offered = await this.db.one<{ offered_methods: number[] }>('SELECT offered_methods FROM payment_attempts WHERE id=$1', [a.id]);
        return this.ezone.createLink({
          reference: a.reference, amountMinor: a.amount_minor, expiresAt: a.expires_at, methodIds: offered!.offered_methods,
          customer: { firstName: order.first_name, lastName: order.last_name, phone: order.phone },
          // An order from the app comes back to a page that hands the customer over to the app.
          redirectUrl: new URL(`/pay/${a.id}${order.channel === 'WEB' ? '' : '?app=1'}`, this.config.PUBLIC_WEB_URL).href,
        });
      });
      if (!link.link) throw new EzoneError('UNAVAILABLE', true, 'link has no address');
      await this.db.query(
        `UPDATE payment_attempts SET link_id=$2, link_url=$3, creating_until=NULL, next_check_at=now()+interval '20 seconds' WHERE id=$1`, [a.id, link.id, link.link]);
      return { url: link.link, paymentId: a.id };
    } catch (e) {
      if (!(e instanceof EzoneError)) throw e;
      if (e.maybeDone) await this.db.query(`UPDATE payment_attempts SET creating_until=NULL, next_check_at=now()+interval '30 seconds' WHERE id=$1`, [a.id]);
      else await this.db.query(`UPDATE payment_attempts SET status='FAILED', creating_until=NULL, next_check_at=NULL WHERE id=$1 AND link_id IS NULL`, [a.id]);
      throw new AppError('PAYMENT_UNAVAILABLE', 503);
    }
  }

  // ------------------------------------------------------------ is it paid?

  private async link(a: Attempt): Promise<PaymentLink | null> {
    if (a.link_id !== null) return this.ezoneCall(() => this.ezone.getLink(Number(a.link_id)));
    const found = await this.ezoneCall(() => this.ezone.findLink(a.reference, a.amount_minor));
    if (found) await this.db.query('UPDATE payment_attempts SET link_id=$2, link_url=$3 WHERE id=$1 AND link_id IS NULL', [a.id, found.id, found.link]);
    return found;
  }

  /** The only way an Ezone payment becomes paid: we ask Ezone about our own link. Safe to call any number of times. */
  async confirm(attemptId: string): Promise<'PAID' | 'PENDING' | 'REVIEW' | 'CLOSED'> {
    const a = await this.db.one<Attempt>('SELECT * FROM payment_attempts WHERE id=$1', [attemptId]);
    if (!a) throw new AppError('NOT_FOUND', 404);
    if (a.status === 'PAID' || a.status === 'PAID_LATE' || a.status === 'PAID_DUPLICATE') return 'PAID';
    if (a.status === 'REVIEW') return 'REVIEW';
    if (a.status === 'FAILED') return 'CLOSED';
    const link = await this.link(a);
    if (!link) return a.status === 'PENDING' ? 'PENDING' : 'CLOSED';
    const result = evaluateLink(link, a.reference, a.amount_minor);
    if (result === 'NOT_CONFIRMED') return a.status === 'PENDING' ? 'PENDING' : 'CLOSED';
    if (result === 'MISMATCH') {
      await this.review(a.id, link);
      return 'REVIEW';
    }
    await this.paid(a);
    await this.readMethod(a.id).catch(() => {}); // for display only, never delays delivery
    return 'PAID';
  }

  private async review(attemptId: string, link: PaymentLink): Promise<void> {
    await this.db.tx(async q => {
      const o = await lockByAttempt(q, attemptId);
      const a = await q.one<Attempt>(`SELECT * FROM payment_attempts WHERE id=$1 FOR UPDATE`, [attemptId]);
      if (a!.status !== 'PENDING' && a!.status !== 'EXPIRED') return;
      const detail = `MISMATCH paid=${link.totalAmountPaid} amount=${link.amount} ${link.currency}`;
      const other = await q.one(`SELECT 1 FROM payment_attempts WHERE order_id=$1 AND id<>$2 AND status IN ('PENDING','PAID','REVIEW')`, [o.id, attemptId]);
      if (!other) await q.query(`UPDATE payment_attempts SET status='REVIEW', next_check_at=NULL WHERE id=$1`, [attemptId]);
      else await q.query('UPDATE payment_attempts SET next_check_at=NULL WHERE id=$1', [attemptId]);
      await q.query(`UPDATE orders SET attention=$2, status=CASE WHEN paid_at IS NULL THEN 'NEEDS_REVIEW' ELSE status END WHERE id=$1`, [o.id, detail]);
    });
  }

  private async paid(before: Attempt): Promise<void> {
    // Priced outside the transaction. Only used when the payment came after the order had expired.
    const lines = await this.db.query<{ variant_id: string; face_minor: bigint; n: number }>('SELECT variant_id, face_minor, count(*)::int n FROM order_items WHERE order_id=$1 GROUP BY 1,2', [before.order_id]);
    const today = await this.catalog.quote(this.db, lines.map(l => ({ variantId: l.variant_id, faceMinor: l.face_minor, quantity: l.n }))).catch(() => null);

    await this.db.tx(async q => {
      const o = await lockByAttempt(q, before.id);
      const a = (await q.one<Attempt>('SELECT * FROM payment_attempts WHERE id=$1 FOR UPDATE', [before.id]))!;
      if (a.status !== 'PENDING' && a.status !== 'EXPIRED') return;

      const fee = feeOf(a.amount_minor, o.fee_bps);
      const duplicate = o.paid_at !== null;
      await post(q, `pay:${a.id}`, [
        { account: acc.ezone, ccy: 'LYD', minor: a.amount_minor - fee },
        { account: acc.fees, ccy: 'LYD', minor: fee },
        { account: duplicate ? acc.refunds : acc.orders, ccy: 'LYD', minor: -a.amount_minor },
      ]);
      const readMethod = `next_check_at=now()+interval '1 minute', checks=0`;
      if (duplicate) {
        await q.query(`UPDATE payment_attempts SET status='PAID_DUPLICATE', ${readMethod} WHERE id=$1`, [a.id]);
        await q.query(`INSERT INTO refunds(order_id, attempt_id, amount_minor, reason) VALUES($1,$2,$3,'DUPLICATE_PAYMENT') ON CONFLICT (attempt_id) DO NOTHING`, [o.id, a.id, a.amount_minor]);
        await notify(q, `dup:${a.id}`, o.phone, 'REFUND_CHOICE', { order: orderNumber(o.number), orderId: a.order_id });
        return;
      }
      // Another attempt may still be open, when an older link is the one that got paid.
      await q.query(`UPDATE payment_attempts SET status='EXPIRED', next_check_at=now()+interval '5 minutes', checks=0 WHERE order_id=$1 AND id<>$2 AND status='PENDING'`, [o.id, a.id]);
      const late = o.status === 'EXPIRED';
      await q.query(`UPDATE payment_attempts SET status=$2, ${readMethod} WHERE id=$1`, [a.id, late ? 'PAID_LATE' : 'PAID']);
      await q.query(`UPDATE orders SET status='PROCESSING', paid_at=now(), attention=NULL WHERE id=$1`, [o.id]);
      if (late && (!today || today.totalMinor > o.total_minor)) {
        for (const i of await q.query('SELECT id, order_id, price_minor FROM order_items WHERE order_id=$1 ORDER BY id', [o.id])) await owedBack(q, i, 'PAID_TOO_LATE');
        await settleOrder(q, o.id);
        await notify(q, `late:${a.id}`, o.phone, 'REFUND_CHOICE', { order: orderNumber(o.number), orderId: a.order_id });
        return;
      }
      await afterPaid(q, o);
    });
  }

  /** Ezone tells us which method was used only in the link's transaction list. */
  private async readMethod(attemptId: string): Promise<void> {
    const a = await this.db.one<Attempt>('SELECT * FROM payment_attempts WHERE id=$1', [attemptId]);
    if (!a || a.link_id === null || a.paid_method) return;
    const name = await this.ezone.paidMethod(Number(a.link_id));
    if (name) await this.db.query('UPDATE payment_attempts SET paid_method=$2, next_check_at=NULL WHERE id=$1', [a.id, name]);
  }

  /** Turns the link off, checks once more, then expires the attempt and frees the reserved codes. */
  private async close(attemptId: string): Promise<void> {
    const a = await this.db.one<Attempt>('SELECT * FROM payment_attempts WHERE id=$1', [attemptId]);
    if (!a || a.status !== 'PENDING') return;
    const found = await this.link(a).catch(() => { throw new AppError('PAYMENT_UNAVAILABLE', 503); });
    if (found) {
      await this.ezoneCall(() => this.ezone.disableLink(found.id)).catch(() => { throw new AppError('PAYMENT_UNAVAILABLE', 503); });
      if ((await this.confirm(attemptId)) !== 'PENDING') return; // it was paid while we were closing it
    }
    await this.db.tx(async q => {
      const o = await lockByAttempt(q, attemptId);
      const r = await q.one(`UPDATE payment_attempts SET status='EXPIRED', checks=0, next_check_at=now()+interval '5 minutes' WHERE id=$1 AND status='PENDING' RETURNING id`, [attemptId]);
      if (r && o.status === 'AWAITING_PAYMENT') {
        await q.query(`UPDATE orders SET status='EXPIRED' WHERE id=$1`, [o.id]);
        await releaseLocal(q, o.id);
      }
    });
  }

  /** Asks Ezone again about a payment that did not add up. Useful after they have corrected it. */
  async recheck(attemptId: string, by: string): Promise<'PAID' | 'PENDING' | 'REVIEW' | 'CLOSED'> {
    await this.db.tx(async q => {
      const o = await lockByAttempt(q, attemptId);
      if (!o) throw new AppError('NOT_FOUND', 404);
      const a = await q.one(`UPDATE payment_attempts SET status='PENDING', next_check_at=now()+interval '20 seconds', checks=0 WHERE id=$1 AND status='REVIEW' RETURNING id`, [attemptId]);
      if (!a) throw new AppError('NOT_IN_REVIEW', 409);
      // An old price is honoured only if it is still today's price, as with any late payment.
      if (o.status === 'NEEDS_REVIEW') await q.query(`UPDATE orders SET attention=NULL, status=CASE WHEN price_expires < now() THEN 'EXPIRED' ELSE 'AWAITING_PAYMENT' END WHERE id=$1`, [o.id]);
      await audit(q, by, 'payment.recheck', orderNumber(o.number));
    });
    return this.confirm(attemptId);
  }

  // ------------------------------------------------------------ after the customer returns

  async status(session: Session, attemptId: string): Promise<PaymentView> {
    const a = await this.db.one<{ order_id: string; status: string }>(
      'SELECT a.order_id, a.status FROM payment_attempts a JOIN orders o ON o.id=a.order_id WHERE a.id=$1 AND o.buyer_id=$2', [attemptId, session.customerId]);
    if (!a) throw new AppError('NOT_FOUND', 404);
    // The page asks every second or two. Pass on at most one question every 3 seconds.
    const ask = await this.db.one(
      `UPDATE payment_attempts SET asked_at=now() WHERE id=$1 AND status IN ('PENDING','EXPIRED') AND (asked_at IS NULL OR asked_at < now()-interval '3 seconds') RETURNING id`, [attemptId]);
    const known = a.status.startsWith('PAID') ? 'PAID' : a.status === 'REVIEW' ? 'REVIEW' : a.status === 'PENDING' ? 'PENDING' : 'CLOSED';
    // A slow or broken gateway is "still waiting", never "failed".
    const r = ask ? await this.confirm(attemptId).catch(() => known) : known;
    return { orderId: a.order_id, state: r === 'PAID' ? 'PAID' : r === 'REVIEW' ? 'REVIEW' : r === 'CLOSED' ? 'NOT_PAID' : 'WAITING' };
  }

  /** A notification is only a hint to go and ask Ezone. It never marks anything paid. */
  async webhook(raw: Buffer, signature: string | undefined): Promise<void> {
    if (!ezoneSignatureOk(raw, signature, this.config.EZONE_WEBHOOK_SECRET)) throw new AppError('BAD_SIGNATURE', 401);
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw.toString());
      if (!parsed || typeof parsed !== 'object') throw new Error();
      body = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k.toLowerCase(), v]));
    } catch {
      throw new AppError('BAD_BODY', 400);
    }
    const key = `${String(body.event)}:${String(body.transactionid)}`;
    await this.db.tx(async q => {
      await q.query(`INSERT INTO gateway_events(gateway, event_key, body) VALUES('EZONE',$1,$2) ON CONFLICT DO NOTHING`, [key, raw.toString()]);
      if (typeof body.orderreference === 'string') {
        await q.query(`UPDATE payment_attempts SET next_check_at=now() WHERE reference=$1 AND status IN ('PENDING','EXPIRED')`, [body.orderreference]);
      }
    });
  }

  /** Looks at payments whose time has come. Returns how many it handled. */
  async runDue(limit = 20): Promise<number> {
    const due = await this.db.query<Attempt>(
      `UPDATE payment_attempts SET checks=checks+1, next_check_at=now()+interval '2 minutes'
       WHERE id IN (SELECT id FROM payment_attempts WHERE next_check_at <= now() ORDER BY next_check_at LIMIT $1 FOR UPDATE SKIP LOCKED) RETURNING *`, [limit]);
    await Promise.all(due.map(a => this.check(a).catch(e => console.error(`payment check ${a.reference}: ${(e as Error).message}`))));
    return due.length;
  }

  private async check(a: Attempt): Promise<void> {
    const again = (seconds: number | null) =>
      this.db.query('UPDATE payment_attempts SET next_check_at=now()+make_interval(secs => $2) WHERE id=$1 AND status=$3', [a.id, seconds, a.status]);
    if (a.status === 'PAID' || a.status === 'PAID_LATE' || a.status === 'PAID_DUPLICATE') {
      await again(a.checks >= 6 ? null : a.checks * 120);
      return this.readMethod(a.id);
    }
    if (a.status !== 'PENDING' && a.status !== 'EXPIRED') { await again(null); return; }
    if ((await this.confirm(a.id)) === 'PAID') return;
    if (a.status === 'EXPIRED') {
      const next = LATE_CHECKS_MIN[a.checks];
      await again(next === undefined ? null : next * 60);
    } else if (a.expires_at.getTime() + GRACE_MS < Date.now()) await this.close(a.id);
    else await again(Math.min(60, 10 + a.checks * 5));
  }

  /** Orders that were never taken to payment. */
  async expireAbandoned(): Promise<void> {
    const rows = await this.db.query<{ id: string }>(
      `SELECT id FROM orders o WHERE status='AWAITING_PAYMENT' AND price_expires < now() - interval '3 minutes'
         AND NOT EXISTS (SELECT 1 FROM payment_attempts a WHERE a.order_id=o.id AND a.status='PENDING') LIMIT 100`);
    for (const { id } of rows) {
      await this.db.tx(async q => {
        const o = await q.one(
          `UPDATE orders o SET status='EXPIRED' WHERE id=$1 AND status='AWAITING_PAYMENT' AND price_expires < now()
             AND NOT EXISTS (SELECT 1 FROM payment_attempts a WHERE a.order_id=o.id AND a.status='PENDING') RETURNING id`, [id]);
        if (o) await releaseLocal(q, id);
      });
    }
  }

  // ------------------------------------------------------------ paying with the store balance

  async balance(session: Session): Promise<bigint> {
    return -(await balanceOf(this.db, acc.balance(session.customerId)));
  }

  async balanceView(session: Session): Promise<BalanceView> {
    const rows = await this.db.query<{ minor: bigint; at: Date; refund: boolean; number: bigint }>(
      `SELECT -e.minor minor, t.at, t.event_key LIKE 'refund:%' refund, o.number FROM ledger_entries e
       JOIN ledger_accounts a ON a.id=e.account_id JOIN ledger_tx t ON t.id=e.tx_id
       LEFT JOIN refunds r ON t.event_key='refund:' || r.id
       JOIN orders o ON o.id=r.order_id OR t.event_key='balance-pay:' || o.id
       WHERE a.code=$1 AND a.ccy='LYD' ORDER BY e.id DESC LIMIT 50`, [acc.balance(session.customerId)]);
    return {
      minor: Number(await this.balance(session)),
      moves: rows.map(r => ({ kind: r.refund ? 'REFUND' : 'PURCHASE', minor: Number(r.minor), order: orderNumber(r.number), at: r.at.toISOString() })),
    };
  }

  async payWithBalance(session: Session, orderId: string): Promise<void> {
    if (!session.verified) throw new AppError('LOGIN_REQUIRED', 403);
    // An open Ezone link must be closed first, or the customer could pay twice.
    const open = await this.db.one<{ id: string }>(
      `SELECT a.id FROM payment_attempts a JOIN orders o ON o.id=a.order_id WHERE a.order_id=$1 AND o.buyer_id=$2 AND a.status='PENDING'`, [orderId, session.customerId]);
    if (open) {
      const r = await this.confirm(open.id).catch(() => { throw new AppError('PAYMENT_UNAVAILABLE', 503); });
      if (r === 'PENDING') await this.close(open.id);
    }
    await this.db.tx(async q => {
      await q.query('SELECT 1 FROM customers WHERE id=$1 FOR UPDATE', [session.customerId]); // one balance payment at a time
      const o = await q.one<OrderRow>('SELECT * FROM orders WHERE id=$1 AND buyer_id=$2 FOR UPDATE', [orderId, session.customerId]);
      if (!o) throw new AppError('NOT_FOUND', 404);
      if (o.paid_at) throw new AppError('ALREADY_PAID', 409);
      if (o.status === 'NEEDS_REVIEW') throw new AppError('ORDER_IN_REVIEW', 409);
      if (await q.one(`SELECT 1 FROM payment_attempts WHERE order_id=$1 AND status='PENDING'`, [orderId])) throw new AppError('PAYMENT_BUSY', 503);
      await this.holdPrice(q, o);
      const have = -(await balanceOf(q, acc.balance(session.customerId)));
      if (have < o.total_minor) throw new AppError('LOW_BALANCE', 409, { missingMinor: Number(o.total_minor - have) });
      await post(q, `balance-pay:${o.id}`, [
        { account: acc.balance(session.customerId), ccy: 'LYD', minor: o.total_minor },
        { account: acc.orders, ccy: 'LYD', minor: -o.total_minor },
      ]);
      await q.query(`UPDATE orders SET status='PROCESSING', paid_at=now() WHERE id=$1`, [o.id]);
      await afterPaid(q, o);
    });
  }
}

/** Always lock the order before its attempt, so two workers cannot deadlock. */
async function lockByAttempt(q: Q, attemptId: string): Promise<OrderRow> {
  return (await q.one<OrderRow>('SELECT * FROM orders WHERE id=(SELECT order_id FROM payment_attempts WHERE id=$1) FOR UPDATE', [attemptId]))!;
}

/**
 * Two people decided what a payment that did not add up was really worth. That money is owed back, and the customer can pay again.
 * Zero means nothing arrived.
 */
export async function settleReview(q: Q, attemptId: string, received: bigint): Promise<void> {
  const o = await lockByAttempt(q, attemptId);
  const a = await q.one<Attempt>('SELECT * FROM payment_attempts WHERE id=$1 FOR UPDATE', [attemptId]);
  if (!a || a.status !== 'REVIEW') throw new AppError('NOT_IN_REVIEW', 409);
  if (received > 0n) {
    const fee = feeOf(received, o.fee_bps);
    await post(q, `pay:${a.id}`, [
      { account: acc.ezone, ccy: 'LYD', minor: received - fee },
      { account: acc.fees, ccy: 'LYD', minor: fee },
      { account: acc.refunds, ccy: 'LYD', minor: -received },
    ]);
    await q.query(`INSERT INTO refunds(order_id, attempt_id, amount_minor, reason) VALUES($1,$2,$3,'WRONG_AMOUNT')`, [o.id, a.id, received]);
    await notify(q, `review:${a.id}`, o.phone, 'REFUND_CHOICE', { order: orderNumber(o.number), orderId: a.order_id });
  }
  await q.query('UPDATE payment_attempts SET status=$2, next_check_at=NULL WHERE id=$1', [a.id, received > 0n ? 'PAID_DUPLICATE' : 'FAILED']);
  await q.query(`UPDATE orders SET attention=NULL, status=CASE WHEN status='NEEDS_REVIEW' THEN 'EXPIRED' ELSE status END WHERE id=$1`, [o.id]);
  if (o.status === 'NEEDS_REVIEW') await releaseLocal(q, o.id);
}

/** Same transaction as the payment, so a crash cannot leave a paid order that nobody delivers. */
async function afterPaid(q: Q, o: OrderRow): Promise<void> {
  await q.query(`UPDATE order_items SET next_run_at=now() WHERE order_id=$1`, [o.id]);
  await q.query('DELETE FROM cart_items c USING order_items i WHERE i.order_id=$1 AND c.customer_id=$2 AND c.variant_id=i.variant_id AND c.face_minor=i.face_minor', [o.id, o.buyer_id]);
}

export async function notify(q: Q, key: string, phone: string, kind: string, data: object): Promise<void> {
  await q.query('INSERT INTO notifications(dedupe_key, phone, kind, data) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [key, phone, kind, JSON.stringify(data)]);
}
