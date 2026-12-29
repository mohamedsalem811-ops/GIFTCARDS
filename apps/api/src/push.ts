import type { Db } from './db.js';

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  /** A screen inside the app. Never a card code. */
  url: string;
}

export interface PushSender {
  /** Returns the addresses that no longer exist, so they can be forgotten. */
  send(messages: PushMessage[]): Promise<string[]>;
}

/** Development only: prints instead of sending. */
export class ConsolePush implements PushSender {
  async send(messages: PushMessage[]) {
    for (const m of messages) console.log(`[push to ${m.to.slice(0, 24)}…] ${m.title}: ${m.body}`);
    return [];
  }
}

/** Expo's service passes the message on to Google and Apple. */
export class ExpoPush implements PushSender {
  constructor(private readonly accessToken?: string, private readonly url = 'https://exp.host/--/api/v2/push/send') {}

  async send(messages: PushMessage[]): Promise<string[]> {
    const gone: string[] = [];
    for (let i = 0; i < messages.length; i += 100) {
      const batch = messages.slice(i, i + 100);
      const res = await fetch(this.url, {
        method: 'POST', signal: AbortSignal.timeout(10_000),
        headers: { 'content-type': 'application/json', accept: 'application/json', ...(this.accessToken ? { authorization: `Bearer ${this.accessToken}` } : {}) },
        body: JSON.stringify(batch.map(m => ({ to: m.to, title: m.title, body: m.body, data: { url: m.url }, sound: 'default', priority: 'high', channelId: 'orders' }))),
      });
      if (!res.ok) throw new Error(`push service answered ${res.status}`);
      const { data } = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
      data?.forEach((ticket, n) => { if (ticket.details?.error === 'DeviceNotRegistered') gone.push(batch[n]!.to); });
    }
    return gone;
  }
}

const PER_CUSTOMER = 5;

export class PushService {
  constructor(private readonly db: Db, private readonly sender: PushSender) {}

  /** The app calls this at every start, so the address follows whoever is signed in on that phone. */
  async register(customerId: string, token: string, platform: 'ANDROID' | 'IOS'): Promise<void> {
    await this.db.tx(async q => {
      await q.query(
        `INSERT INTO push_devices(token, customer_id, platform) VALUES($1,$2,$3)
         ON CONFLICT (token) DO UPDATE SET customer_id=EXCLUDED.customer_id, platform=EXCLUDED.platform, seen_at=now()`, [token, customerId, platform]);
      await q.query(
        `DELETE FROM push_devices WHERE customer_id=$1 AND token NOT IN (SELECT token FROM push_devices WHERE customer_id=$1 ORDER BY seen_at DESC LIMIT $2)`, [customerId, PER_CUSTOMER]);
    });
  }

  async forget(customerId: string, token: string): Promise<void> {
    await this.db.query('DELETE FROM push_devices WHERE token=$1 AND customer_id=$2', [token, customerId]);
  }

  /** `to` picks the customers. Sending is best effort: the text message is what must arrive. */
  async send(to: { buyerOfOrder: string } | { phone: string }, message: Omit<PushMessage, 'to'>): Promise<number> {
    const devices = 'phone' in to
      ? await this.db.query<{ token: string }>('SELECT d.token FROM push_devices d JOIN customers c ON c.id=d.customer_id WHERE c.phone=$1 AND NOT c.is_blocked', [to.phone])
      : await this.db.query<{ token: string }>('SELECT d.token FROM push_devices d JOIN orders o ON o.buyer_id=d.customer_id WHERE o.id=$1', [to.buyerOfOrder]);
    if (!devices.length) return 0;
    const gone = await this.sender.send(devices.map(d => ({ ...message, to: d.token })));
    if (gone.length) await this.db.query('DELETE FROM push_devices WHERE token = ANY($1)', [gone]);
    return devices.length - gone.length;
  }
}
