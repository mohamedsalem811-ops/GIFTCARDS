import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { codeAt, currentStep, matchStep } from '../src/admin/totp.js';
import { createApp } from '../src/http.js';
import { getSettings, setSettings } from '../src/settings.js';
import { booksAreClean, card, member, openShop, order, reference, type Shop, visitor } from './shop.js';

let s: Shop;
let app: NestFastifyApplication;
const password = 'a long enough password';
const panel = { origin: 'http://localhost:3001' };

const call = async (method: 'GET' | 'POST', url: string, cookie = '', body?: unknown, headers: Record<string, string> = panel) => {
  const r = await app.inject({ method, url: `/admin/${url}`, headers: { ...headers, ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { payload: body as object }) });
  return { status: r.statusCode, body: r.body ? r.json() : null, code: r.body ? r.json().error?.code : undefined, headers: r.headers };
};
const fromBase32 = (text: string) => {
  const bits = [...text].map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map(b => parseInt(b, 2)));
};
interface Person { login: string; secret: Buffer; cookie: string; id: string }

/** Sets up an account the way a person does, then signs in. */
async function person(login: string, role: 'OWNER' | 'MANAGER' | 'SUPPORT'): Promise<Person> {
  const { setupToken: token } = await s.staff.invite({ login, name: login, role }, 'test');
  const secret = fromBase32((await call('POST', 'setup', '', { token })).body.secret);
  expect((await call('POST', 'setup/finish', '', { token, password, code: codeAt(secret, currentStep()) })).status).toBe(204);
  const cookie = await signIn(login, secret);
  return { login, secret, cookie, id: (await call('GET', 'me', cookie)).body.id };
}
async function signIn(login: string, secret: Buffer): Promise<string> {
  await s.db.query('UPDATE staff SET totp_step=0 WHERE login=$1', [login]); // as if half a minute had passed
  const r = await call('POST', 'login', '', { login, password, code: codeAt(secret, currentStep()) });
  expect(r.status).toBe(204);
  return String(r.headers['set-cookie']).split(';')[0]!;
}

let owner: Person, manager: Person, support: Person;
beforeAll(async () => {
  s = await openShop();
  app = await createApp(s);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = await person('owner', 'OWNER');
  manager = await person('manager', 'MANAGER');
  support = await person('support', 'SUPPORT');
});
afterAll(async () => { await app?.close(); await s?.close(); });

const ask = (who: Person, kind: string, payload: object) => call('POST', 'changes', who.cookie, { kind, payload });
const decide = (who: Person, id: number, approve = true) => call('POST', `changes/${id}/decide`, who.cookie, { approve });
const price = async () => (await card(s, 'playstation-us', 10)).priceMinor;

/** An order paid with a wrong amount, waiting for a person. */
async function wrongPayment(paidLyd: number) {
  const who = await visitor(s);
  const o = await order(s, who);
  const pay = await s.payments.startEzone(who, o.id);
  const link = [...s.sim.links.values()].find(l => l.orderReference === `${o.number}-1`)!;
  link.totalAmountPaid = paidLyd;
  expect(await s.payments.confirm(pay.paymentId)).toBe('REVIEW');
  return { who, o, link, attempt: pay.paymentId };
}
/** A paid order whose card nobody can deliver, with the money on its way back through the gateway. */
async function gatewayRefund() {
  const who = await visitor(s);
  const o = await order(s, who);
  const pay = await s.payments.startEzone(who, o.id);
  s.sim.pay(await reference(s, o.id));
  await s.payments.confirm(pay.paymentId);
  s.supplier.fault = s.backup.fault = 'reject';
  await s.fulfillment.runDue();
  s.supplier.fault = s.backup.fault = 'none';
  await s.orders.chooseRefund(who, o.id, 'GATEWAY');
  return (await s.db.one<{ id: string }>('SELECT id FROM refunds WHERE order_id=$1', [o.id]))!.id;
}

describe('signing in', () => {
  it('makes the same codes as the standard', () => {
    // RFC 6238, appendix B, last six digits.
    const secret = Buffer.from('12345678901234567890');
    expect(codeAt(secret, currentStep(59_000))).toBe('287082');
    expect(codeAt(secret, currentStep(1_111_111_109_000))).toBe('081804');
    expect(matchStep(secret, '287082', 89_000)).toBe(1);
    expect(matchStep(secret, '287082', 120_000)).toBeNull();
  });

  it('needs the password and the code, and says nothing about which was wrong', async () => {
    const code = () => codeAt(owner.secret, currentStep());
    for (const b of [{ login: 'owner', password: 'wrong wrong wrong', code: code() }, { login: 'owner', password, code: '000000' }, { login: 'nobody', password, code: code() }]) {
      expect(await call('POST', 'login', '', b)).toMatchObject({ status: 401, code: 'WRONG_LOGIN' });
    }
    await signIn('owner', owner.secret);
  });

  it('accepts a code only once', async () => {
    await signIn('owner', owner.secret);
    const r = await call('POST', 'login', '', { login: 'owner', password, code: codeAt(owner.secret, currentStep() - 1) });
    expect(r.status).toBe(401);
    await signIn('owner', owner.secret);
  });

  it('locks after five wrong tries, even when they come together', async () => {
    const p = await person('locked', 'MANAGER');
    await Promise.all(Array.from({ length: 12 }, () => call('POST', 'login', '', { login: 'locked', password: 'not the password', code: '123456' })));
    await s.db.query(`UPDATE staff SET totp_step=0 WHERE login='locked'`);
    const good = () => call('POST', 'login', '', { login: 'locked', password, code: codeAt(p.secret, currentStep()) });
    expect((await good()).status).toBe(401);
    await s.db.query(`UPDATE staff SET locked_until=now() WHERE login='locked'`);
    expect((await good()).status).toBe(204);
  });

  it('gives a cookie that scripts and other sites cannot use, and forgets it at sign-out', async () => {
    await s.db.query(`UPDATE staff SET totp_step=0 WHERE login='manager'`);
    const r = await call('POST', 'login', '', { login: 'manager', password, code: codeAt(manager.secret, currentStep()) });
    expect(r.headers['set-cookie']).toMatch(/HttpOnly.*SameSite=Strict/i);
    const cookie = String(r.headers['set-cookie']).split(';')[0]!;
    expect((await call('GET', 'me', cookie)).body).toMatchObject({ login: 'manager', role: 'MANAGER' });
    await call('POST', 'logout', cookie);
    expect((await call('GET', 'me', cookie)).status).toBe(401);
  });

  it('ends a session after an hour without use', async () => {
    const cookie = await signIn('support', support.secret);
    await s.db.query(`UPDATE staff_sessions SET seen_at=now()-interval '61 minutes' WHERE staff_id=$1`, [support.id]);
    expect((await call('GET', 'me', cookie)).status).toBe(401);
    support.cookie = await signIn('support', support.secret);
  });

  it('keeps passwords and second-step secrets unreadable in the database', async () => {
    const r = await s.db.one<{ password_hash: string; totp_secret: Buffer }>(`SELECT * FROM staff WHERE login='owner'`);
    expect(r!.password_hash).not.toContain(password);
    expect(r!.totp_secret.includes(owner.secret)).toBe(false);
    await expect(s.db.query(`UPDATE staff SET totp_secret=NULL WHERE login='owner'`)).rejects.toThrow(/check/);
  });

  it('uses a setup link once, and refuses a weak password or a wrong code', async () => {
    const { setupToken: token } = await s.staff.invite({ login: 'fresh', name: 'Fresh', role: 'SUPPORT' }, 'test');
    const secret = fromBase32((await call('POST', 'setup', '', { token })).body.secret);
    const finish = (p: string, code = codeAt(secret, currentStep())) => call('POST', 'setup/finish', '', { token, password: p, code });
    expect((await finish('short')).status).toBe(422);
    expect((await finish('fresh fresh fresh')).code).toBe('WEAK_PASSWORD');
    expect((await finish(password, '000000')).code).toBe('WRONG_CODE');
    expect((await finish(password)).status).toBe(204);
    expect((await finish(password)).code).toBe('SETUP_EXPIRED');
  });
});

describe('who may do what', () => {
  const uuid = randomUUID();
  const routes: [method: 'GET' | 'POST', url: string, least: 'SUPPORT' | 'MANAGER' | 'OWNER'][] = [
    ['GET', 'me', 'SUPPORT'], ['GET', 'orders', 'SUPPORT'], ['GET', `orders/${uuid}`, 'SUPPORT'], ['GET', 'customers', 'SUPPORT'],
    ['GET', 'overview', 'MANAGER'], ['GET', 'refunds', 'MANAGER'], ['GET', 'pricing', 'MANAGER'], ['GET', 'changes', 'MANAGER'], ['GET', 'products', 'MANAGER'], ['GET', `products/${uuid}`, 'MANAGER'],
    ['GET', 'supplier', 'MANAGER'], ['GET', 'launch', 'MANAGER'], ['GET', 'log', 'MANAGER'], ['GET', 'staff', 'OWNER'],
    ['POST', `orders/${uuid}/ask-again`, 'MANAGER'], ['POST', `payments/${uuid}/recheck`, 'MANAGER'], ['POST', `customers/${uuid}/block`, 'MANAGER'], ['POST', 'switches', 'MANAGER'],
    ['POST', `refunds/${uuid}/approve`, 'MANAGER'], ['POST', `refunds/${uuid}/sent`, 'MANAGER'], ['POST', 'changes/preview', 'MANAGER'], ['POST', 'changes', 'MANAGER'], ['POST', 'changes/1/decide', 'MANAGER'],
    ['POST', 'rate', 'MANAGER'], ['POST', 'rate/1/dismiss', 'MANAGER'], ['POST', 'methods/fetch', 'MANAGER'], ['POST', 'methods/order', 'MANAGER'], ['POST', 'methods/x', 'MANAGER'],
    ['POST', `products/${uuid}`, 'MANAGER'], ['POST', `variants/${uuid}`, 'MANAGER'], ['POST', 'images', 'MANAGER'], ['POST', 'supplier/items', 'MANAGER'], ['POST', 'supplier/cost', 'MANAGER'],
    ['POST', 'supplier/simulated/sync', 'MANAGER'], ['POST', 'supplier/simulated/min-balance', 'MANAGER'], ['POST', 'look', 'MANAGER'], ['POST', 'launch/confirm', 'MANAGER'], ['POST', 'books/run', 'MANAGER'],
    ['POST', 'launch/open', 'OWNER'], ['POST', 'launch/contacts', 'OWNER'], ['POST', 'staff', 'OWNER'], ['POST', `staff/${uuid}`, 'OWNER'], ['POST', `staff/${uuid}/reset`, 'OWNER'],
  ];
  const open = ['POST login', 'POST logout', 'POST setup', 'POST setup/finish'];

  it('lists every route here, so a new one cannot be forgotten', () => {
    const tree: string = app.getHttpAdapter().getInstance().printRoutes({ commonPrefix: false });
    let path: string[] = [];
    const found: string[] = [];
    for (const line of tree.split('\n')) {
      const m = /^([│\s]*)[├└]── (\S*) ?(?:\(([^)]*)\))?/.exec(line);
      if (!m) continue;
      path = [...path.slice(0, m[1]!.length / 4), m[2]!];
      const full = path.join('');
      if (full.startsWith('/admin')) for (const v of (m[3] ?? '').split(', ')) if (v && v !== 'HEAD') found.push(`${v} ${full.slice(7)}`);
    }
    const shape = (u: string) => u.replace(uuid, ':id').replace('changes/1/', 'changes/:id/').replace('rate/1/', 'rate/:id/').replace('methods/x', 'methods/:code').replace('/simulated/', '/:code/');
    expect(found.sort()).toEqual([...open, ...routes.map(([m, u]) => `${m} ${shape(u)}`)].sort());
  });

  it('refuses everyone below the needed role', async () => {
    const people = [['', 0], [support.cookie, 1], [manager.cookie, 2]] as const;
    const rank = { SUPPORT: 1, MANAGER: 2, OWNER: 3 };
    for (const [method, url, least] of routes) {
      for (const [cookie, level] of people) {
        if (level >= rank[least]) continue;
        const r = await call(method, url, cookie, method === 'POST' ? {} : undefined);
        expect([url, r.status]).toEqual([url, level === 0 ? 401 : 403]);
      }
    }
  });

  it('takes changes only from the panel, and never from a customer session', async () => {
    const body = { target: 'ezone', open: false };
    for (const headers of [{}, { origin: 'http://shop.test' }, { origin: 'https://evil.example' }] as Record<string, string>[]) {
      expect((await call('POST', 'switches', owner.cookie, body, headers)).code).toBe('BAD_ORIGIN');
      expect((await call('POST', '../%61dmin/switches', owner.cookie, body, headers)).status).not.toBe(204);
    }
    const customer = `lc_session=${await s.auth.guest()}; lc_staff=${await s.auth.guest()}`;
    expect((await call('GET', 'orders', customer)).status).toBe(401);
    expect((await getSettings(s.db, 'sales')).ezoneOpen).toBe(true);
  });
});

describe('changes that need two people', () => {
  it('shows the effect on prices first, and changes nothing yet', async () => {
    const before = await price();
    const r = await call('POST', 'changes/preview', manager.cookie, { kind: 'PRICING', payload: { marginBps: 800 } });
    expect(r.body.prices.before).toHaveLength(10);
    const [old, now] = [r.body.prices.before[0], r.body.prices.after[0]];
    expect(now.priceMinor).toBeGreaterThan(old.priceMinor);
    expect(await price()).toBe(before);
    expect((await getSettings(s.db, 'pricing')).marginBps).toBe(400);
  });

  it('needs another person to approve, and then gives exactly the shown prices', async () => {
    const shown = (await call('POST', 'changes/preview', manager.cookie, { kind: 'PRICING', payload: { marginBps: 600 } })).body.prices.after;
    const { id } = (await ask(manager, 'PRICING', { marginBps: 600 })).body;
    expect((await getSettings(s.db, 'pricing')).marginBps).toBe(400);
    expect(await decide(manager, id)).toMatchObject({ status: 403, code: 'SECOND_PERSON' });
    expect((await decide(support, id)).status).toBe(403);
    expect((await call('GET', 'me', owner.cookie)).body.waiting).toBe(1);
    expect((await call('GET', 'me', manager.cookie)).body.waiting).toBe(0);
    expect((await decide(owner, id)).status).toBe(204);
    expect((await getSettings(s.db, 'pricing')).marginBps).toBe(600);
    expect(await s.catalog.sample(s.db)).toEqual(shown);
    expect((await decide(owner, id)).code).toBe('ALREADY_DECIDED');
    const log = await s.db.one<{ data: { before: { marginBps: number }; after: { marginBps: number } }; actor: string }>(`SELECT * FROM audit_log WHERE action='settings.change' AND target='pricing' ORDER BY id DESC LIMIT 1`);
    expect(log).toMatchObject({ actor: 'owner', data: { before: { marginBps: 400 }, after: { marginBps: 600 } } });
  });

  it('cannot be approved by the same person even straight in the database', async () => {
    const { id } = (await ask(manager, 'PRICING', { bufferBps: 150 })).body;
    await expect(s.db.query(`UPDATE change_requests SET status='APPROVED', decided_by=requested_by, decided_at=now() WHERE id=$1`, [id])).rejects.toThrow(/check/);
    expect((await decide(manager, id, false)).status).toBe(204); // taking your own request back is fine
    expect((await getSettings(s.db, 'pricing')).bufferBps).toBe(100);
  });

  it('refuses an approval when the value has moved since, or the request is old', async () => {
    const { id } = (await ask(manager, 'PRICING', { marginBps: 700 })).body;
    await setSettings(s.db, 'pricing', { marginBps: 500 }, 'test');
    expect((await decide(owner, id)).code).toBe('CHANGE_STALE');
    await setSettings(s.db, 'pricing', { marginBps: 600 }, 'test');
    await s.db.query(`UPDATE change_requests SET requested_at=now()-interval '4 days' WHERE id=$1`, [id]);
    expect((await decide(owner, id)).code).toBe('CHANGE_TOO_OLD');
    await decide(owner, id, false);
  });

  it('allows one open change for the same thing, and no empty or foreign ones', async () => {
    const { id } = (await ask(manager, 'FEE', { code: 'ezone-1', feeBps: 250 })).body;
    expect((await ask(owner, 'FEE', { code: 'ezone-1', feeBps: 300 })).code).toBe('CHANGE_PENDING');
    expect((await ask(owner, 'FEE', { code: 'ezone-2', feeBps: 100 })).code).toBe('NOTHING_TO_CHANGE');
    expect((await ask(owner, 'FEE', { code: 'nothing', feeBps: 100 })).status).toBe(404);
    for (const bad of [{}, { marginBps: -1 }, { marginBps: 9000 }, { marginBps: '5' }, { launched: true }]) expect((await ask(owner, 'PRICING', bad)).status).toBe(422);
    expect((await ask(owner, 'PRICING', { stopAfterHours: 2 })).code).toBe('STOP_BEFORE_WARN');
    const before = await price();
    await decide(owner, id);
    expect(await price()).toBeGreaterThan(before); // the dearest method sets the price
  });

  it('approves once when two people press together', async () => {
    const third = await person('third', 'MANAGER');
    const { id } = (await ask(manager, 'LIMITS', { storeDailyCapMinor: 10_000_000 })).body;
    const r = await Promise.all([decide(owner, id), decide(third, id)]);
    expect(r.map(x => x.status).sort()).toEqual([204, 409]);
    expect((await getSettings(s.db, 'sales')).storeDailyCapMinor).toBe(10_000_000);
  });

  it('applies a normal rate at once, and sends a big jump to a second person', async () => {
    expect((await call('POST', 'rate', manager.cookie, { rateMicro: 11_600_000 })).body).toEqual({ applied: true });
    expect((await call('POST', 'rate', manager.cookie, { rateMicro: 14_000_000 })).body).toEqual({ applied: false });
    const now = () => s.db.one<{ m: bigint }>(`SELECT rate_micro m FROM fx_rates WHERE status='APPLIED' ORDER BY id DESC LIMIT 1`);
    expect((await now())!.m).toBe(11_600_000n);
    const open = (await call('GET', 'changes', owner.cookie)).body.find((c: { status: string }) => c.status === 'PENDING');
    expect(open).toMatchObject({ kind: 'RATE', mine: false, after: { rateMicro: 14_000_000 } });
    expect(open.prices.after[0].priceMinor).toBeGreaterThan(open.prices.before[0].priceMinor);
    await decide(owner, open.id);
    expect((await now())!.m).toBe(14_000_000n);
    await s.rates.setManually(11_500_000n, 'test');
  });

  it('lets a person drop a rate that paused sales', async () => {
    expect(await s.rates.submit('test', 13_000_000n, new Date())).toBe('PAUSED');
    const { rate } = (await call('GET', 'overview', owner.cookie)).body.attention;
    expect(rate).toMatchObject({ status: 'PAUSED', rateMicro: 13_000_000 });
    expect((await call('POST', `rate/${rate.id}/dismiss`, owner.cookie)).status).toBe(204);
    expect(await price()).toBeGreaterThan(0);
  });
});

describe('orders that need a person', () => {
  it('owes back what really arrived when a payment does not add up', async () => {
    const { who, o, attempt } = await wrongPayment(50);
    expect((await call('GET', 'orders?filter=ATTENTION', support.cookie)).body.rows[0]).toMatchObject({ number: o.number, status: 'NEEDS_REVIEW' });
    const { id } = (await ask(manager, 'WRONG_AMOUNT', { attemptId: attempt, receivedMinor: 50_000 })).body;
    expect((await decide(owner, id)).status).toBe(204);
    const v = await s.orders.view(who, o.id);
    expect(v).toMatchObject({ status: 'EXPIRED', refund: { chooseMinor: 50_000 } });
    const me = await member(s, '+218925550001', who);
    await s.orders.chooseRefund(me, o.id, 'BALANCE');
    expect(await s.payments.balance(me)).toBe(50_000n);
    expect((await s.books.run()).problems).toEqual([]);
  });

  it('can ask Ezone again after they correct the payment', async () => {
    const { who, o, link, attempt } = await wrongPayment(1);
    link.totalAmountPaid = link.amount;
    expect((await call('POST', `payments/${attempt}/recheck`, manager.cookie)).body.state).toBe('PAID');
    await s.fulfillment.runDue();
    expect((await s.orders.view(who, o.id)).status).toBe('COMPLETED');
  });

  it('tries the next supplier only after two people confirm the first never sent the card', async () => {
    const who = await visitor(s);
    const o = await order(s, who);
    const pay = await s.payments.startEzone(who, o.id);
    s.sim.pay(await reference(s, o.id));
    await s.payments.confirm(pay.paymentId);
    s.supplier.fault = 'down';
    await s.fulfillment.runDue();
    s.supplier.fault = 'none';
    const full = (await call('GET', `orders/${o.id}`, manager.cookie)).body;
    expect(full.items[0].source[0].status).toBe('UNKNOWN');
    const { id } = (await ask(manager, 'SUPPLIER_REFUSED', { itemId: full.items[0].id })).body;
    expect((await decide(owner, id)).status).toBe(204);
    await s.fulfillment.runDue();
    // No second supplier is linked to this card, so the money goes back instead of a second purchase from the first.
    expect((await s.orders.view(who, o.id)).items[0]!.status).toBe('REFUND_PENDING');
  });

  it('sends money back through the gateway only with two people, once', async () => {
    const id = await gatewayRefund();
    const sent = (who: Person) => call('POST', `refunds/${id}/sent`, who.cookie, { gatewayRef: 'EZ-778' });
    expect((await sent(owner)).code).toBe('NOTHING_TO_DECIDE'); // not approved yet
    expect((await call('POST', `refunds/${id}/approve`, manager.cookie)).status).toBe(204);
    expect((await sent(manager)).code).toBe('SECOND_PERSON');
    const both = await Promise.all([sent(owner), sent(owner)]);
    expect(both.map(r => r.status).sort()).toEqual([204, 409]);
    expect((await call('GET', 'refunds?done=1', owner.cookie)).body[0]).toMatchObject({ id, step: 'DONE', gatewayRef: 'EZ-778', approvedBy: 'manager', sentBy: 'owner' });
    expect((await s.books.run()).problems).toEqual([]);
  });

  it('never shows a card code to staff', async () => {
    const who = await visitor(s);
    const o = await order(s, who);
    const pay = await s.payments.startEzone(who, o.id);
    s.sim.pay(await reference(s, o.id));
    await s.payments.confirm(pay.paymentId);
    await s.fulfillment.runDue();
    const { code } = await s.orders.reveal(who, o.id, (await s.orders.view(who, o.id)).items[0]!.id, null);
    const seen = JSON.stringify((await call('GET', `orders/${o.id}`, owner.cookie)).body);
    expect(seen).not.toContain(code);
    expect(JSON.parse(seen).items[0]).toMatchObject({ status: 'DELIVERED', opened: 1 });
  });

  it('finds an order by number, name or phone, however the phone is written', async () => {
    const o = await order(s, await visitor(s));
    for (const q of [o.number, o.number.slice(3)]) expect((await call('GET', `orders?q=${q}`, support.cookie)).body.rows[0].number).toBe(o.number);
    for (const q of ['0912345678', '+218 91 234 5678', 'سالم']) expect((await call('GET', `orders?q=${encodeURIComponent(q)}`, support.cookie)).body.total).toBeGreaterThan(3);
    expect((await call('GET', `orders?q=${encodeURIComponent('100%')}`, support.cookie)).body.total).toBe(0);
  });
});

describe('products', () => {
  it('keeps a new supplier card hidden until everything about it is filled in', async () => {
    s.supplier.items.set('PSN-AE-20', { sku: 'PSN-AE-20', name: 'PlayStation UAE 20 USD', currency: 'USD', minFaceMinor: 2000n, maxFaceMinor: 2000n, costRatio: '0.98', inStock: true });
    await s.suppliers.sync('simulated');
    const { fresh, brands } = (await call('GET', 'supplier', manager.cookie)).body;
    expect(fresh.map((f: { sku: string }) => f.sku)).toEqual(['PSN-AE-20']);
    const brand = brands.find((b: { name: string }) => b.name === 'PlayStation');
    const add = await call('POST', 'supplier/items', manager.cookie, { supplier: 'simulated', sku: 'PSN-AE-20', region: 'AE', brand: { id: brand.brandId } });
    const id = add.body.productId;
    const shown = async () => (await s.catalog.list({})).some(p => p.slug === 'playstation-ae');
    expect(await shown()).toBe(false);
    expect((await call('POST', `products/${id}`, manager.cookie, { isActive: true })).code).toBe('NOT_READY');
    const webp = Buffer.alloc(40);
    webp.write('RIFF', 0, 'latin1'); webp.writeUInt32LE(32, 4); webp.write('WEBPVP8 ', 8, 'latin1'); webp.writeUInt16LE(800, 26); webp.writeUInt16LE(506, 28);
    const { imageKey } = (await call('POST', 'images', manager.cookie, { data: webp.toString('base64') })).body;
    expect((await call('POST', `products/${id}`, manager.cookie, { imageKey, isActive: true })).status).toBe(204);
    expect(await shown()).toBe(true);
    const img = await app.inject({ method: 'GET', url: `/v1/images/${imageKey}` });
    expect([img.headers['content-type'], img.headers['x-content-type-options'], img.rawPayload.equals(webp)]).toEqual(['image/webp', 'nosniff', true]);
  });

  it('takes only real pictures and plain text', async () => {
    const html = Buffer.from('<script>alert(1)</script>'.padEnd(60)).toString('base64');
    expect((await call('POST', 'images', manager.cookie, { data: html })).code).toBe('BAD_IMAGE');
    const id = (await call('GET', 'products', manager.cookie)).body.products[0].id;
    for (const bad of [{ name: '<b>x</b>' }, { is_active: true }, { imageKey: 'u-missing' }, { category: 'none' }]) expect((await call('POST', `products/${id}`, manager.cookie, bad)).status).toBe(422);
  });

  it('switches payment methods for new links, and keeps the chosen order', async () => {
    const codes = (await s.desk.methods()).map(m => m.code);
    await call('POST', 'methods/order', manager.cookie, { codes: [...codes].reverse() });
    expect((await s.desk.methods()).map(m => m.code)).toEqual([...codes].reverse());
    expect((await call('POST', 'methods/order', manager.cookie, { codes: codes.slice(1) })).status).toBe(422);
    await call('POST', 'methods/ezone-2', manager.cookie, { isEnabled: false });
    expect((await s.payments.methods()).ezone.logos.map(l => l.key)).not.toContain('sadad');
    await call('POST', 'methods/ezone-2', manager.cookie, { isEnabled: true });
  });
});

describe('launch', () => {
  it('sells only to test numbers until the shop is opened', async () => {
    await setSettings(s.db, 'sales', { launched: false, testPhones: ['+218925550002'] }, 'test');
    await expect(order(s, await visitor(s))).rejects.toMatchObject({ code: 'NOT_OPEN_YET' });
    await order(s, await member(s, '+218925550002'));
  });

  it('keeps the shop closed while anything is missing, whatever the button says', async () => {
    const r = await call('POST', 'launch/open', owner.cookie);
    expect(r).toMatchObject({ status: 409, code: 'NOT_READY' });
    expect(r.body.error.details).toEqual(expect.arrayContaining(['EZONE_LIVE', 'SUPPLIER_REAL', 'OUTSIDE_TEST']));
    expect((await call('POST', 'launch/open', manager.cookie)).status).toBe(403);
  });

  it('records who confirmed what, lets a backup test expire, and does not accept an empty limit', async () => {
    const item = async (code: string) => (await call('GET', 'launch', owner.cookie)).body.launch.items.find((i: { code: string }) => i.code === code);
    for (const code of ['BACKUP_RESTORED', 'BUYER_LIMITS']) await call('POST', 'launch/confirm', manager.cookie, { item: code, isDone: true, note: 'done' });
    expect(await item('BACKUP_RESTORED')).toMatchObject({ ok: true, confirmed: { name: 'manager', note: 'done' } });
    expect(await item('BUYER_LIMITS')).toMatchObject({ ok: false });
    await setSettings(s.db, 'sales', { guestDailyLimitMinor: 500_000, verifiedDailyLimitMinor: 2_000_000 }, 'test');
    expect(await item('BUYER_LIMITS')).toMatchObject({ ok: true });
    await expect(s.db.query('DELETE FROM launch_confirmations')).rejects.toThrow(/append-only/);
    expect((await call('POST', 'launch/confirm', owner.cookie, { item: 'EZONE_LIVE', isDone: true })).status).toBe(422);
  });

  it('counts the stop buttons as tried only when both were turned off and on', async () => {
    const tried = async () => (await s.launch.view()).items.find(i => i.code === 'STOPS_TRIED')!.ok;
    expect(await tried()).toBe(false);
    for (const target of ['ezone', 'supplier']) for (const open of [false, true]) await call('POST', 'switches', manager.cookie, { target, open });
    expect(await tried()).toBe(true);
    expect((await call('POST', 'switches', manager.cookie, { target: 'supplier:none', open: false })).status).toBe(404);
  });

  it('warns the owner once a day when something breaks after launch', async () => {
    await setSettings(s.db, 'sales', { launched: true, alertPhone: '+218925550003' }, 'test');
    await s.launch.alert();
    await s.launch.alert();
    const n = await s.db.query<{ data: { code: string } }>(`SELECT data FROM notifications WHERE kind='ALERT'`);
    expect(new Set(n.map(x => x.data.code)).size).toBe(n.length);
    expect(n.map(x => x.data.code)).toContain('EZONE_LIVE');
  });

  it('serves the look chosen by staff until its last day', async () => {
    const look = async () => (await app.inject({ method: 'GET', url: '/v1/look' })).json().season;
    expect(await look()).toBe('auto');
    await call('POST', 'look', manager.cookie, { season: 'SEA', until: null });
    expect(await look()).toBe('sea');
    await call('POST', 'look', manager.cookie, { season: 'SNOW', until: '2020-01-01' });
    expect(await look()).toBe('auto');
  });
});

describe('people', () => {
  it('closes an account at once, and never your own', async () => {
    const p = await person('leaving', 'MANAGER');
    expect((await call('GET', 'orders', p.cookie)).status).toBe(200);
    await call('POST', `staff/${p.id}`, owner.cookie, { isActive: false });
    expect((await call('GET', 'orders', p.cookie)).status).toBe(401);
    expect((await call('POST', `staff/${owner.id}`, owner.cookie, { isActive: false })).code).toBe('NOT_YOURSELF');
    expect((await call('POST', `staff/${owner.id}/reset`, owner.cookie)).code).toBe('NOT_YOURSELF');
  });

  it('stops the old password when an account is reset', async () => {
    const p = await person('phone.lost', 'MANAGER');
    const { setupToken } = (await call('POST', `staff/${p.id}/reset`, owner.cookie)).body;
    expect((await call('GET', 'orders', p.cookie)).status).toBe(401);
    expect((await call('POST', 'login', '', { login: 'phone.lost', password, code: codeAt(p.secret, currentStep()) })).status).toBe(401);
    expect((await call('POST', 'setup', '', { token: setupToken })).body.login).toBe('phone.lost');
    expect((await call('POST', 'staff', owner.cookie, { login: 'phone.lost', name: 'Again', role: 'OWNER' })).code).toBe('LOGIN_TAKEN');
  });

  it('names the order, the person or the product in the log instead of an id', async () => {
    const { body } = await call('GET', 'log', owner.cookie);
    const all = body.rows as { action: string; target: string | null; about: string | null }[];
    for (let p = 2; p <= body.pages; p++) all.push(...(await call('GET', `log?page=${p}`, owner.cookie)).body.rows);
    const ids = all.filter(r => /[0-9a-f]{8}-[0-9a-f-]{27}$/.test(r.target ?? ''));
    expect(ids.length).toBeGreaterThan(3);
    expect(ids.filter(r => !r.about)).toEqual([]);
    expect(all.some(r => r.action === 'refund.approve' && /^LC-\d+$/.test(r.about!))).toBe(true);
  });

  it('never writes a setup link or a password in the log', async () => {
    const all = JSON.stringify((await s.db.query('SELECT * FROM audit_log')).map((r: { data: object; target: string }) => [r.data, r.target]));
    expect(all).not.toMatch(/setupToken|password|secret/i);
  });
});

describe('daily matching', () => {
  it('finds money that is in one place and not in the other', async () => {
    expect((await s.books.run()).problems).toEqual([]);
    const paid = [...s.sim.links.values()].find(l => l.totalAmountPaid > 0 && l.totalAmountPaid === l.amount)!;
    paid.totalAmountPaid = 0;
    await s.db.query(`UPDATE refunds SET amount_minor=amount_minor+1 WHERE id=(SELECT id FROM refunds WHERE status='PENDING' LIMIT 1)`);
    const codes = (await s.books.run()).problems.map(p => p.code);
    expect(codes).toEqual(expect.arrayContaining(['GATEWAY_DIFFERS', 'REFUNDS_TOTAL']));
    expect(Object.keys(await booksAreClean(s)).length).toBeGreaterThan(5);
  });
});
