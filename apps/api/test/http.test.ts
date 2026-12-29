import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/http.js';
import { basket, card, member, openShop, order, reference, type Shop, visitor } from './shop.js';

let s: Shop;
let app: NestFastifyApplication;
beforeAll(async () => {
  s = await openShop();
  app = await createApp(s);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});
afterAll(async () => { await app?.close(); await s?.close(); });

const call = async (method: 'GET' | 'POST' | 'PUT', url: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
  const r = await app.inject({
    method, url, headers: { ...(opts.cookie ? { cookie: opts.cookie } : {}), ...opts.headers },
    ...(opts.body !== undefined ? { payload: opts.body as object } : {}),
  });
  return { status: r.statusCode, body: r.body ? r.json() : null, headers: r.headers };
};
const visit = async () => String((await call('POST', '/v1/session')).headers['set-cookie']).split(';')[0]!;

describe('http', () => {
  it('sells a card from end to end, with a cookie that scripts cannot read', async () => {
    const first = await call('POST', '/v1/session');
    expect(first.headers['set-cookie']).toMatch(/HttpOnly.*SameSite=Lax/i);
    const cookie = String(first.headers['set-cookie']).split(';')[0]!;
    const c = await card(s, 'netflix-us', 25);
    const o = await call('POST', '/v1/orders', { cookie, body: { ...basket([c]), phone: '091 234 5678' }, headers: { 'idempotency-key': randomUUID() } });
    expect(o.status).toBe(201);
    const pay = await call('POST', `/v1/orders/${o.body.id}/payments`, { cookie, body: { method: 'EZONE' } });
    expect(pay).toMatchObject({ status: 200, body: { state: 'REDIRECT' } });
    const ref = await reference(s, o.body.id);
    const hook = s.sim.webhook(ref, s.sim.pay(ref));
    const got = await call('POST', '/webhooks/ezone', { body: hook.body, headers: { 'content-type': 'application/json', 'x-signature': hook.signature } });
    expect(got.status).toBe(200);
    expect((await call('GET', `/v1/payments/${pay.body.paymentId}`, { cookie })).body.state).toBe('PAID');
    await s.fulfillment.runDue();
    const code = await call('POST', `/v1/orders/${o.body.id}/items/${o.body.items[0].id}/reveal`, { cookie });
    expect(code.body.code).toMatch(/^TEST-/);
    expect(code.headers['cache-control']).toBe('no-store');
  });

  it('sends an app customer back to the app after paying, and a website customer to the website', async () => {
    const c = await card(s, 'netflix-us', 25);
    const back = async (headers: Record<string, string>) => {
      const cookie = await visit();
      const o = await call('POST', '/v1/orders', { cookie, body: { ...basket([c]), phone: '0912345678' }, headers: { 'idempotency-key': randomUUID(), ...headers } });
      expect(o.status).toBe(201);
      const pay = await call('POST', `/v1/orders/${o.body.id}/payments`, { cookie, body: { method: 'EZONE' } });
      const row = await s.db.one<{ channel: string }>('SELECT channel FROM orders WHERE id=$1', [o.body.id]);
      return { channel: row!.channel, url: s.sim.byReference(await reference(s, o.body.id))!.redirectUrl, id: pay.body.paymentId as string };
    };
    const app = await back({ 'x-leptis-app': 'android' });
    expect(app.channel).toBe('ANDROID');
    expect(app.url).toMatch(new RegExp(`/pay/${app.id}\\?app=1$`));
    expect((await back({ 'x-leptis-app': 'ios' })).channel).toBe('IOS');
    const web = await back({});
    expect(web.channel).toBe('WEB');
    expect(web.url).toMatch(new RegExp(`/pay/${web.id}$`));
    // A made-up name is a website order, never a wholesale one.
    expect((await back({ 'x-leptis-app': 'b2b' })).channel).toBe('WEB');
  });

  it('takes a phone address only from our apps, and only a real one', async () => {
    const cookie = await visit();
    const token = `ExponentPushToken[${randomUUID().replaceAll('-', '')}]`;
    expect((await call('POST', '/v1/push/devices', { cookie, body: { token } })).status).toBe(400);
    expect((await call('POST', '/v1/push/devices', { body: { token }, headers: { 'x-leptis-app': 'android' } })).status).toBe(401);
    expect((await call('POST', '/v1/push/devices', { cookie, body: { token: 'nope' }, headers: { 'x-leptis-app': 'android' } })).status).toBe(422);
    expect((await call('POST', '/v1/push/devices', { cookie, body: { token }, headers: { 'x-leptis-app': 'ios' } })).status).toBe(204);
    expect((await s.db.one<{ platform: string }>('SELECT platform FROM push_devices WHERE token=$1', [token]))!.platform).toBe('IOS');
    expect((await call('POST', '/v1/push/devices/remove', { cookie, body: { token } })).status).toBe(204);
    expect(await s.db.one('SELECT 1 FROM push_devices WHERE token=$1', [token])).toBeNull();
  });

  it('deletes an account in two steps and signs the browser out', async () => {
    const phone = '+218915550001';
    const guest = await visit();
    await call('POST', '/v1/session/code', { body: { phone } });
    const sent = () => /\d{6}/.exec(s.texts.findLast(t => t.phone === phone)!.text)![0];
    const cookie = String((await call('POST', '/v1/session/verify', { cookie: guest, body: { phone, code: sent() } })).headers['set-cookie']).split(';')[0]!;
    expect((await call('POST', '/v1/account/delete/code', { cookie: await visit() })).status).toBe(403);
    expect((await call('POST', '/v1/account/delete/code', { cookie })).body).toEqual({ balanceMinor: 0 });
    expect((await call('POST', '/v1/account/delete', { cookie, body: { code: 'abc', balanceMinor: 0 } })).status).toBe(422);
    const done = await call('POST', '/v1/account/delete', { cookie, body: { code: sent(), balanceMinor: 0 } });
    expect(done.status).toBe(204);
    expect(String(done.headers['set-cookie'])).toMatch(/lc_session=;/);
    expect((await call('GET', '/v1/orders', { cookie })).status).toBe(401);
  });

  it('refuses a changed notification', async () => {
    const hook = s.sim.webhook('LC-1-1', 5);
    const r = await call('POST', '/webhooks/ezone', { body: hook.body.replace('LC-1-1', 'LC-1-2'), headers: { 'content-type': 'application/json', 'x-signature': hook.signature } });
    expect(r).toMatchObject({ status: 401, body: { error: { code: 'BAD_SIGNATURE' } } });
  });

  it('needs a session, a valid body and our own website', async () => {
    expect((await call('GET', '/v1/orders')).status).toBe(401);
    const cookie = await visit();
    expect((await call('POST', '/v1/orders', { cookie, body: { items: [] }, headers: { 'idempotency-key': randomUUID() } })).status).toBe(422);
    expect((await call('PUT', '/v1/cart/items', { cookie, body: {}, headers: { origin: 'https://evil.example' } })).body.error.code).toBe('BAD_ORIGIN');
    expect((await call('GET', '/v1/orders/not-an-id', { cookie })).status).toBe(400);
    expect((await call('GET', '/v1/nothing')).status).toBe(404);
  });

  it('finds products by Arabic name, and treats % as text', async () => {
    expect((await call('GET', `/v1/products?q=${encodeURIComponent('ببجي')}`)).body.map((p: any) => p.slug)).toEqual(['pubg-mobile-global']);
    expect((await call('GET', '/v1/products?q=%25')).body).toEqual([]);
  });
});

describe('gifts', () => {
  it('open only for the number they were sent to, without the price', async () => {
    const buyer = await visitor(s);
    const o = await s.orders.create(buyer, randomUUID(), { ...basket([await card(s, 'apple-us', 10)]), firstName: 'evil.com 091', gift: { phone: '+218927778888', message: 'كل عام وانت بخير' } });
    const { paymentId } = await s.payments.startEzone(buyer, o.id);
    const friend = await member(s, '+218927778888');
    expect(await s.orders.gifts(friend)).toEqual([]);
    s.sim.pay(await reference(s, o.id));
    await s.payments.confirm(paymentId);
    await s.fulfillment.runDue();
    await s.notifications.runDue();
    const sms = s.texts.filter(t => t.phone === '+218927778888').at(-1)!.text;
    expect(sms).toMatch(/^evil com بعثلك/);

    const [g] = await s.orders.gifts(friend);
    expect(g).toMatchObject({ message: 'كل عام وانت بخير', items: [{ name: 'Apple', opened: false }] });
    expect(JSON.stringify(g)).not.toContain('+2189');
    expect(JSON.stringify(g)).not.toContain('priceMinor');
    expect((await s.orders.reveal(friend, o.id, g!.items[0]!.id, null)).code).toMatch(/^TEST-/);
    expect((await s.orders.gifts(friend))[0]!.items[0]!.opened).toBe(true);

    const other = await member(s, '+218927778889');
    expect(await s.orders.gifts(other)).toEqual([]);
    await expect(s.orders.reveal(other, o.id, g!.items[0]!.id, null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(s.orders.view(friend, o.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('product page', () => {
  it('is found by its address', async () => {
    expect((await call('GET', '/v1/products/playstation-us')).body).toMatchObject({ brand: 'playstation', region: 'US', color: '#00439C' });
    expect((await call('GET', '/v1/products/nothing-here')).status).toBe(404);
  });
});

describe('login', () => {
  it('moves the guest orders of this browser to the account', async () => {
    const guest = await visitor(s);
    const o = await order(s, guest);
    const me = await member(s, '+218923334444', guest);
    expect(me.verified).toBe(true);
    expect((await s.orders.list(me)).map(x => x.id)).toEqual([o.id]);
    expect(await s.orders.list(guest)).toEqual([]);
  });

  it('stops guessing after five wrong codes and sends at most three in 15 minutes', async () => {
    const phone = '+218925556666';
    await s.auth.requestCode(phone);
    const code = /\d{6}/.exec(s.texts.at(-1)!.text)![0];
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await expect(s.auth.verifyCode(phone, wrong, null)).rejects.toMatchObject({ code: 'WRONG_CODE' });
    await expect(s.auth.verifyCode(phone, code, null)).rejects.toMatchObject({ code: 'WRONG_CODE' });
    await s.auth.requestCode(phone);
    await s.auth.requestCode(phone);
    await expect(s.auth.requestCode(phone)).rejects.toMatchObject({ code: 'TOO_MANY_CODES' });
  });
});

describe('ledger', () => {
  it('cannot be edited or unbalanced', async () => {
    await expect(s.db.query('UPDATE ledger_entries SET minor=1')).rejects.toThrow('append-only');
    await expect(s.db.query('DELETE FROM ledger_tx')).rejects.toThrow('append-only');
    await expect(s.db.tx(async q => {
      const t = await q.one(`INSERT INTO ledger_tx(event_key) VALUES('bad') RETURNING id`);
      const a = await q.one(`INSERT INTO ledger_accounts(code, ccy) VALUES('x','LYD') RETURNING id`);
      await q.query('INSERT INTO ledger_entries(tx_id, account_id, minor) VALUES($1,$2,5)', [t.id, a.id]);
    })).rejects.toThrow('unbalanced');
  });
});
