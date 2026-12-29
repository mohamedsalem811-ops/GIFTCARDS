import type { BooksView } from '@leptis/contracts';
import { evaluateLink, type EzoneClient } from '@leptis/payments';
import type { Db } from '../db.js';
import { acc, balanceOf } from '../ledger.js';

type Problem = BooksView['problems'][number];

/** Compares our orders, our ledger and Ezone once a day. It only reports: a person decides what to do. */
export class BooksService {
  constructor(private readonly db: Db, private readonly ezone: EzoneClient) {}

  async last(): Promise<BooksView | null> {
    const r = await this.db.one<{ at: Date; checked: number; problems: Problem[] }>('SELECT at, checked, problems FROM reconciliations ORDER BY id DESC LIMIT 1');
    return r && { at: r.at.toISOString(), checked: r.checked, problems: r.problems };
  }

  /** Runs at most once in 20 hours when called by the timer. */
  async runDaily(): Promise<void> {
    if (!(await this.db.one(`SELECT 1 FROM reconciliations WHERE at > now()-interval '20 hours'`))) await this.run();
  }

  async run(): Promise<BooksView> {
    const problems = await this.inside();
    const paid = await this.db.query<{ reference: string; link_id: bigint | null; amount_minor: bigint; status: string }>(
      `SELECT a.reference, a.link_id, a.amount_minor, a.status FROM payment_attempts a JOIN ledger_tx t ON t.event_key='pay:' || a.id
       WHERE t.at > now()-interval '3 days' AND a.link_id IS NOT NULL ORDER BY t.at DESC LIMIT 1000`);
    const queue = [...paid];
    const ask = async () => {
      for (let a = queue.shift(); a; a = queue.shift()) {
        try {
          const link = await this.ezone.getLink(Number(a.link_id));
          const wrong = await this.db.one(`SELECT 1 FROM refunds r JOIN payment_attempts p ON p.id=r.attempt_id WHERE p.reference=$1 AND r.reason='WRONG_AMOUNT'`, [a.reference]);
          if (!wrong && evaluateLink(link, a.reference, a.amount_minor) !== 'PAID') problems.push({ code: 'GATEWAY_DIFFERS', about: a.reference });
        } catch {
          problems.push({ code: 'GATEWAY_NO_ANSWER', about: a.reference });
        }
      }
    };
    await Promise.all(Array.from({ length: 5 }, ask));
    const r = await this.db.one<{ at: Date }>('INSERT INTO reconciliations(checked, problems) VALUES($1,$2) RETURNING at', [paid.length, JSON.stringify(problems.slice(0, 200))]);
    return { at: r!.at.toISOString(), checked: paid.length, problems };
  }

  /** One transaction, so that an order being delivered at this moment is not counted twice. */
  private inside(): Promise<Problem[]> {
    return this.db.tx(async q => {
      await q.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const out: Problem[] = [];
      const orders = (code: string, where: string) =>
        q.query<{ n: bigint }>(`SELECT o.number n FROM orders o WHERE ${where} ORDER BY 1 LIMIT 50`).then(rows => out.push(...rows.map(r => ({ code, about: `LC-${r.n}` }))));
      await orders('PAID_NOT_IN_BOOKS', `o.paid_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ledger_tx t WHERE t.event_key='balance-pay:' || o.id)
        AND NOT EXISTS (SELECT 1 FROM payment_attempts a JOIN ledger_tx t ON t.event_key='pay:' || a.id WHERE a.order_id=o.id)`);
      await orders('DELIVERED_NOT_IN_BOOKS', `EXISTS (SELECT 1 FROM order_items i WHERE i.order_id=o.id AND i.status='DELIVERED'
        AND NOT (EXISTS (SELECT 1 FROM ledger_tx t WHERE t.event_key='deliver:' || i.id) AND EXISTS (SELECT 1 FROM vault_codes v WHERE v.item_id=i.id AND v.status='SOLD')))`);
      await orders('LATE_DELIVERY', `o.status='PROCESSING' AND o.paid_at < now()-interval '24 hours'`);
      const owed = await q.one<{ cards: string; refunds: string }>(
        `SELECT (SELECT coalesce(sum(i.price_minor),0)::text FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.paid_at IS NOT NULL AND i.status IN ('PENDING','PROCESSING')) cards,
                (SELECT coalesce(sum(amount_minor),0)::text FROM refunds WHERE status='PENDING') refunds`);
      for (const [code, account, expected] of [['ORDERS_TOTAL', acc.orders, owed!.cards], ['REFUNDS_TOTAL', acc.refunds, owed!.refunds]] as const) {
        const booked = -(await balanceOf(q, account));
        if (booked !== BigInt(expected)) out.push({ code, about: `${Number(booked) / 1000} / ${Number(expected) / 1000}` });
      }
      return out;
    });
  }
}
