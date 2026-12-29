import { randomUUID } from 'node:crypto';
import { EzoneSimulator } from '@leptis/payments';
import { SimulatedSupplier } from '@leptis/suppliers';
import pg from 'pg';
import type { Session } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { seed } from '../src/dev/seed.js';
import { createServices, type Services } from '../src/services.js';

export interface Shop extends Services {
  sim: EzoneSimulator;
  supplier: SimulatedSupplier;
  backup: SimulatedSupplier;
  texts: { phone: string; text: string }[];
  pushed: import('../src/push.js').PushMessage[];
  /** Addresses the push service will report as no longer existing. */
  gone: Set<string>;
  close(): Promise<void>;
}

/** A whole shop with its own database, a simulated gateway and two simulated suppliers. */
export async function openShop(): Promise<Shop> {
  const name = `t_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const url = new URL(process.env.TEST_DATABASE_URL!);
  url.pathname = `/${name}`;

  const sim = new EzoneSimulator();
  const config = loadConfig({
    NODE_ENV: 'test', DATABASE_URL: url.href, PUBLIC_WEB_URL: 'http://shop.test', EZONE_BASE_URL: await sim.start(), EZONE_API_KEY: sim.apiKey,
    EZONE_WEBHOOK_SECRET: sim.webhookSecret, VAULT_KEY: Buffer.alloc(32, 1).toString('base64'), HASH_KEY: Buffer.alloc(32, 2).toString('base64'),
  });
  const supplier = new SimulatedSupplier();
  const backup = new SimulatedSupplier('backup');
  const texts: Shop['texts'] = [];
  const pushed: Shop['pushed'] = [];
  const gone = new Set<string>();
  const s = createServices(config, { suppliers: [supplier, backup], sms: { send: async (phone, text) => void texts.push({ phone, text }) },
    push: { send: async messages => { pushed.push(...messages.filter(m => !gone.has(m.to))); return messages.filter(m => gone.has(m.to)).map(m => m.to); } } });
  await s.db.migrate();
  await seed(s);
  return {
    ...s, sim, supplier, backup, texts, pushed, gone,
    close: async () => {
      await s.db.close();
      await sim.stop();
    },
  };
}

export async function visitor(s: Shop): Promise<Session> {
  return (await s.auth.session(await s.auth.guest()))!;
}

export async function member(s: Shop, phone: string, from: Session | null = null): Promise<Session> {
  await s.auth.requestCode(phone);
  const code = /\d{6}/.exec(s.texts.findLast(t => t.phone === phone)!.text)![0];
  return (await s.auth.session(await s.auth.verifyCode(phone, code, from)))!;
}

export async function card(s: Shop, slug: string, usd: number) {
  const p = (await s.catalog.list({})).find(x => x.slug === slug)!;
  const v = p.variants.find(x => x.minFaceMinor === usd * 100)!;
  return { variantId: v.id, faceMinor: usd * 100, priceMinor: v.priceMinor! };
}

export function basket(items: { variantId: string; faceMinor: number; priceMinor: number }[], quantity = 1) {
  return {
    items: items.map(({ variantId, faceMinor }) => ({ variantId, faceMinor, quantity })), firstName: 'سالم', lastName: 'محمد', phone: '+218912345678',
    expectedTotalMinor: items.reduce((t, i) => t + i.priceMinor * quantity, 0),
  };
}

export async function order(s: Shop, who: Session, slug = 'playstation-us', usd = 10, quantity = 1) {
  return s.orders.create(who, randomUUID(), basket([await card(s, slug, usd)], quantity));
}

/** The reference Ezone knows the latest attempt by. */
export async function reference(s: Shop, orderId: string): Promise<string> {
  return (await s.db.one<{ reference: string }>('SELECT reference FROM payment_attempts WHERE order_id=$1 ORDER BY created_at DESC LIMIT 1', [orderId]))!.reference;
}

/** Moves an order's clock back so that its deadlines have passed. */
export async function rewind(s: Shop, orderId: string, minutes: number): Promise<void> {
  await s.db.query('UPDATE orders SET price_expires=price_expires - make_interval(mins => $2) WHERE id=$1', [orderId, minutes]);
  await s.db.query('UPDATE payment_attempts SET expires_at=expires_at - make_interval(mins => $2), next_check_at=now() WHERE order_id=$1 AND status IN (\'PENDING\',\'EXPIRED\')', [orderId, minutes]);
}

/** Every card is accounted for, and nothing is left hanging in the books. */
export async function booksAreClean(s: Shop): Promise<Record<string, string>> {
  const rows = await s.db.query<{ code: string; ccy: string; total: string }>(
    'SELECT a.code, a.ccy, sum(e.minor)::text total FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id GROUP BY 1,2');
  return Object.fromEntries(rows.map(r => [`${r.code} ${r.ccy}`, r.total]));
}
