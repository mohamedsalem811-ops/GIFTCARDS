import type { SmsSender } from './auth.js';
import type { Db } from './db.js';

/** Never put a card code or a payment link in a message: the payment page shows the customer's name and phone. */
/** The sender's name goes to a stranger's phone, so nothing in it may look like a link or a number. */
const lettersOnly = (s: string) => s.replace(/[^\p{L}\p{M} ]+/gu, ' ').trim().slice(0, 25) || 'صديق';

const texts: Record<string, (d: { order: string; from: string; code: string }, web: string) => string> = {
  READY: (d, web) => `بطاقتك جاهزة، طلب ${d.order}. افتحها من ${web}/account`,
  DELAYED: d => `طلبك ${d.order} مدفوع ومازال قيد التنفيذ. نبعثولك أول ما يجهز.`,
  GIFT: (d, web) => `${lettersOnly(d.from)} بعثلك بطاقة هدية من ليبتس كارد. ادخل برقمك وافتحها: ${web}/account`,
  ALERT: d => `تنبيه من لوحة ليبتس كارد: ${d.code} وقف. افتح اللوحة وراجعه.`,
  REFUND_CHOICE: (d, web) => `في مبلغ راجع لك من الطلب ${d.order}. اختار كيف ترجعه من ${web}/account`,
};

export class NotificationsService {
  constructor(private readonly db: Db, private readonly sms: SmsSender, private readonly web: string) {}

  async runDue(): Promise<number> {
    const due = await this.db.query<{ id: bigint; phone: string; kind: string; data: { order: string; from: string; code: string } }>(
      `UPDATE notifications SET tries=tries+1, next_try_at=CASE WHEN tries < 5 THEN now()+make_interval(mins => (tries+1)*2) END
       WHERE id IN (SELECT id FROM notifications WHERE sent_at IS NULL AND next_try_at <= now() ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED) RETURNING *`);
    for (const n of due) {
      const text = texts[n.kind];
      if (!text) continue;
      try {
        await this.sms.send(n.phone, text(n.data, this.web.replace(/\/$/, '')));
        await this.db.query('UPDATE notifications SET sent_at=now() WHERE id=$1', [n.id]);
      } catch (e) {
        console.error(`message ${n.id}: ${(e as Error).message}`);
      }
    }
    return due.length;
  }
}
