import type { SmsSender } from './auth.js';
import type { Db } from './db.js';
import type { PushService } from './push.js';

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

type Data = { order: string; orderId?: string; from: string; code: string };

/** What shows on the phone's lock screen. Same rule: no card code, and here not even a link. */
const pushes: Record<string, (d: Data) => { title: string; body: string }> = {
  READY: d => ({ title: 'بطاقتك جاهزة', body: `طلب ${d.order}. افتحها توّا.` }),
  DELAYED: d => ({ title: 'طلبك قيد التنفيذ', body: `طلب ${d.order} مدفوع. ننبهوك أول ما يجهز.` }),
  GIFT: d => ({ title: 'وصلتك هدية', body: `${lettersOnly(d.from)} بعثلك بطاقة هدية.` }),
  REFUND_CHOICE: d => ({ title: 'في مبلغ راجع لك', body: `اختار كيف ترجع فلوس الطلب ${d.order}.` }),
};

export class NotificationsService {
  constructor(private readonly db: Db, private readonly sms: SmsSender, private readonly web: string, private readonly push: PushService) {}

  /** An order's news goes to the phone that bought it. A gift goes to the account of the person receiving it. */
  private async notifyApp(n: { phone: string; kind: string; data: Data }): Promise<void> {
    const text = pushes[n.kind];
    if (!text) return;
    if (n.kind === 'GIFT') await this.push.send({ phone: n.phone }, { ...text(n.data), url: '/account' });
    else if (n.data.orderId) await this.push.send({ buyerOfOrder: n.data.orderId }, { ...text(n.data), url: `/order/${n.data.orderId}` });
  }

  async runDue(): Promise<number> {
    const due = await this.db.query<{ id: bigint; phone: string; kind: string; tries: number; data: Data }>(
      `UPDATE notifications SET tries=tries+1, next_try_at=CASE WHEN tries < 5 THEN now()+make_interval(mins => (tries+1)*2) END
       WHERE id IN (SELECT id FROM notifications WHERE sent_at IS NULL AND next_try_at <= now() ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED) RETURNING *`);
    for (const n of due) {
      const text = texts[n.kind];
      if (!text) continue;
      // Once only, however many times the text message has to be tried.
      if (n.tries === 1) await this.notifyApp(n).catch(e => console.error(`push ${n.id}: ${(e as Error).message}`));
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
