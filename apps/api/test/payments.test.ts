import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Session } from '../src/auth.js';
import { setSettings } from '../src/settings.js';
import { basket, booksAreClean, card, member, openShop, order, reference, rewind, type Shop, visitor } from './shop.js';

let s: Shop;
let me: Session;
beforeAll(async () => { s = await openShop(); });
afterAll(() => s?.close());
beforeEach(async () => {
  me = await visitor(s);
  s.sim.fault = 'none';
  s.supplier.fault = 'none';
  await s.db.query('DELETE FROM health');
});

const attempts = (id: string) => s.db.query('SELECT * FROM payment_attempts WHERE order_id=$1 ORDER BY created_at', [id]);
const makeDue = (id: string) => s.db.query('UPDATE payment_attempts SET next_check_at=now() WHERE order_id=$1', [id]);

describe('buying a card', () => {
  it('goes from cart to code', async () => {
    const c = await card(s, 'playstation-us', 10);
    await s.catalog.setCartItem(me.customerId, { variantId: c.variantId, faceMinor: 1000n, quantity: 2 });
    const cart = await s.catalog.cart(me.customerId);
    expect(cart.totalMinor).toBe(c.priceMinor * 2);

    const o = await s.orders.create(me, randomUUID(), basket([c], 2));
    expect(o).toMatchObject({ status: 'AWAITING_PAYMENT', totalMinor: c.priceMinor * 2 });
    const { url, paymentId } = await s.payments.startEzone(me, o.id);
    const page = await (await fetch(url)).text();
    expect(page).toContain((o.totalMinor / 1000).toFixed(2));

    expect((await s.payments.status(me, paymentId)).state).toBe('WAITING');
    s.sim.pay(await reference(s, o.id), 5);
    expect(await s.payments.confirm(paymentId)).toBe('PAID');
    await s.fulfillment.runDue();

    const done = await s.orders.view(me, o.id);
    expect(done).toMatchObject({ status: 'COMPLETED', paidMethod: 'مصرفي باي' });
    const codes = await Promise.all(done.items.map(i => s.orders.reveal(me, o.id, i.id, '1.2.3.4')));
    expect(new Set(codes.map(x => x.code)).size).toBe(2);
    expect((await s.catalog.cart(me.customerId)).items).toEqual([]);

    const seen = await s.db.one('SELECT count(*)::int n FROM code_reveals WHERE customer_id=$1', [me.customerId]);
    expect(seen!.n).toBe(2);
    const stored = await s.db.query('SELECT v.ciphertext FROM vault_codes v JOIN order_items i ON i.id=v.item_id WHERE i.order_id=$1', [o.id]);
    for (const row of stored) expect(row.ciphertext.toString('latin1')).not.toContain('TEST-');
  });

  it('refuses a price the customer did not see', async () => {
    const c = await card(s, 'steam-us', 20);
    await expect(s.orders.create(me, randomUUID(), { ...basket([c]), expectedTotalMinor: c.priceMinor - 500 })).rejects.toMatchObject({ code: 'PRICE_CHANGED' });
  });

  it('checks the supplier before taking money, and names the missing card', async () => {
    const ok = await card(s, 'steam-us', 20);
    const gone = await card(s, 'xbox-us', 25);
    s.supplier.items.get('XBOX-US-25')!.inStock = false;
    await expect(s.orders.create(me, randomUUID(), basket([ok, gone]))).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE', details: { variantId: gone.variantId } });
    s.supplier.items.get('XBOX-US-25')!.inStock = true;
    await s.suppliers.sync('simulated');
  });

  it('makes one order from a repeated request, and refuses the same key with other content', async () => {
    const body = basket([await card(s, 'steam-us', 10)]);
    const key = randomUUID();
    const all = await Promise.all(Array.from({ length: 5 }, () => s.orders.create(me, key, body)));
    expect(new Set(all.map(o => o.id)).size).toBe(1);
    await expect(s.orders.create(me, key, { ...body, firstName: 'علي' })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('hides an order, its payment and its codes from other customers', async () => {
    const o = await order(s, me);
    const { paymentId } = await s.payments.startEzone(me, o.id);
    s.sim.pay(await reference(s, o.id));
    await s.payments.confirm(paymentId);
    await s.fulfillment.runDue();
    const thief = await visitor(s);
    const hidden = { code: 'NOT_FOUND' };
    await expect(s.orders.view(thief, o.id)).rejects.toMatchObject(hidden);
    await expect(s.payments.status(thief, paymentId)).rejects.toMatchObject(hidden);
    await expect(s.payments.startEzone(thief, o.id)).rejects.toMatchObject(hidden);
    await expect(s.orders.reveal(thief, o.id, o.items[0]!.id, null)).rejects.toMatchObject(hidden);
  });
});

describe('payment link', () => {
  it('is created once however many times the button is pressed', async () => {
    const o = await order(s, me);
    s.sim.fault = 'slow-create';
    const before = s.sim.createCalls;
    const urls = await Promise.all(Array.from({ length: 10 }, () => s.payments.startEzone(me, o.id)));
    expect(new Set(urls.map(u => u.url)).size).toBe(1);
    expect(s.sim.createCalls - before).toBe(1);
  });

  it('is found again when the reply to its creation is lost', async () => {
    const o = await order(s, me);
    s.sim.fault = 'create-reply-lost';
    await expect(s.payments.startEzone(me, o.id)).rejects.toMatchObject({ code: 'PAYMENT_UNAVAILABLE' });
    s.sim.fault = 'none';
    const before = s.sim.createCalls;
    const { url } = await s.payments.startEzone(me, o.id);
    expect(s.sim.createCalls).toBe(before);
    expect(url).toContain('/l/');
    expect(await attempts(o.id)).toHaveLength(1);
  });

  it('can be tried again after Ezone refuses', async () => {
    const o = await order(s, me);
    s.sim.fault = 'create-rejected';
    await expect(s.payments.startEzone(me, o.id)).rejects.toMatchObject({ code: 'PAYMENT_UNAVAILABLE' });
    s.sim.fault = 'none';
    expect((await s.payments.startEzone(me, o.id)).url).toContain('/l/');
    expect((await attempts(o.id)).map(a => a.status)).toEqual(['FAILED', 'PENDING']);
  });

  it('offers only the enabled methods, and closes when all are off', async () => {
    await s.db.query('UPDATE payment_methods SET is_enabled=false WHERE gateway_method_id=3');
    const o = await order(s, me);
    await s.payments.startEzone(me, o.id);
    expect(s.sim.byReference(await reference(s, o.id))!.methods).not.toContain(3);
    expect((await s.payments.methods()).ezone.logos.map(l => l.key)).not.toContain('mobicash');

    await s.db.query('UPDATE payment_methods SET is_enabled=false');
    const other = await order(s, me);
    expect((await s.payments.methods()).ezone.available).toBe(false);
    await expect(s.payments.startEzone(me, other.id)).rejects.toMatchObject({ code: 'PAYMENT_UNAVAILABLE' });
    await s.db.query('UPDATE payment_methods SET is_enabled=true');
    const { logos } = (await s.payments.methods()).ezone;
    expect(logos).toHaveLength(14); // 15 methods, two share the Yussor logo
  });

  it('closes after three failures and opens again by itself', async () => {
    const o = await order(s, me);
    s.sim.fault = 'down';
    for (let i = 0; i < 3; i++) await expect(s.payments.startEzone(me, o.id)).rejects.toMatchObject({ code: 'PAYMENT_UNAVAILABLE' });
    expect((await s.payments.methods()).ezone.available).toBe(false);
    await s.payments.probe();
    expect((await s.payments.methods()).ezone.available).toBe(false);
    s.sim.fault = 'none';
    await s.payments.probe();
    expect((await s.payments.methods()).ezone.available).toBe(true);
    expect((await s.payments.startEzone(me, o.id)).url).toContain('/l/');
  });
});

describe('confirming a payment', () => {
  it('delivers once from ten notifications and ten checks at the same time', async () => {
    const o = await order(s, me);
    const { paymentId } = await s.payments.startEzone(me, o.id);
    const ref = await reference(s, o.id);
    const hook = s.sim.webhook(ref, s.sim.pay(ref));
    const bought = s.supplier.purchases;
    await Promise.all(Array.from({ length: 10 }, () => s.payments.webhook(Buffer.from(hook.body), hook.signature)));
    await Promise.all(Array.from({ length: 10 }, () => s.payments.confirm(paymentId)));
    await Promise.all(Array.from({ length: 5 }, () => s.fulfillment.runDue()));
    expect(s.supplier.purchases - bought).toBe(1);
    const events = await s.db.one(`SELECT count(*)::int n FROM gateway_events WHERE body->>'orderReference'=$1`, [ref]);
    expect(events!.n).toBe(1);
    const books = await s.db.one('SELECT count(*)::int n FROM ledger_tx WHERE event_key=$1', [`pay:${paymentId}`]);
    expect(books!.n).toBe(1);
  });

  it('does not trust a notification on its own', async () => {
    const o = await order(s, me);
    await s.payments.startEzone(me, o.id);
    const hook = s.sim.webhook(await reference(s, o.id), 1);
    await expect(s.payments.webhook(Buffer.from(hook.body), 'AAAA')).rejects.toMatchObject({ code: 'BAD_SIGNATURE' });
    await s.payments.webhook(Buffer.from(hook.body), hook.signature); // well signed, but the link is not paid
    await s.payments.runDue();
    expect((await s.orders.view(me, o.id)).status).toBe('AWAITING_PAYMENT');
  });

  it('works when no notification ever arrives and the customer closes the page', async () => {
    const o = await order(s, me);
    await s.payments.startEzone(me, o.id);
    s.sim.pay(await reference(s, o.id));
    await makeDue(o.id);
    await s.payments.runDue();
    await s.fulfillment.runDue();
    expect((await s.orders.view(me, o.id)).status).toBe('COMPLETED');
  });

  it('holds a wrong amount for a person and delivers nothing', async () => {
    const o = await order(s, me);
    const { paymentId } = await s.payments.startEzone(me, o.id);
    s.sim.pay(await reference(s, o.id), 2, 1);
    expect((await s.payments.status(me, paymentId)).state).toBe('REVIEW');
    await s.fulfillment.runDue();
    expect(await s.orders.view(me, o.id)).toMatchObject({ status: 'NEEDS_REVIEW', items: [{ status: 'PENDING' }] });
    await expect(s.payments.startEzone(me, o.id)).rejects.toMatchObject({ code: 'ORDER_IN_REVIEW' });
  });

  it('says "waiting", not "failed", while Ezone is down', async () => {
    const o = await order(s, me);
    const { paymentId } = await s.payments.startEzone(me, o.id);
    s.sim.pay(await reference(s, o.id));
    s.sim.fault = 'down';
    expect((await s.payments.status(me, paymentId)).state).toBe('WAITING');
    s.sim.fault = 'none';
    await s.db.query('UPDATE payment_attempts SET asked_at=NULL');
    expect((await s.payments.status(me, paymentId)).state).toBe('PAID');
  });
});

describe('time running out', () => {
  it('turns the link off, frees the order, and gives a new link at the same price', async () => {
    const o = await order(s, me);
    await s.payments.startEzone(me, o.id);
    const first = await reference(s, o.id);
    await rewind(s, o.id, 15);
    await s.payments.runDue();
    expect((await s.orders.view(me, o.id)).status).toBe('EXPIRED');
    expect(s.sim.byReference(first)!.isEnabled).toBe(false);

    await s.payments.startEzone(me, o.id);
    expect(await reference(s, o.id)).not.toBe(first);
    expect((await s.orders.view(me, o.id)).status).toBe('AWAITING_PAYMENT');
  });

  it('asks the customer again when the price has moved', async () => {
    const o = await order(s, me);
    await s.payments.startEzone(me, o.id);
    await rewind(s, o.id, 15);
    await s.payments.runDue();
    await s.rates.setManually(11_900_000n, 'test');
    await expect(s.payments.startEzone(me, o.id)).rejects.toMatchObject({ code: 'PRICE_CHANGED' });
    await s.rates.setManually(11_500_000n, 'test');
  });

  it('delivers a late payment when the price still holds', async () => {
    const o = await order(s, me);
    await s.payments.startEzone(me, o.id);
    await rewind(s, o.id, 15);
    await s.payments.runDue();
    s.sim.pay(await reference(s, o.id));
    await makeDue(o.id);
    await s.payments.runDue();
    await s.fulfillment.runDue();
    expect((await s.orders.view(me, o.id)).status).toBe('COMPLETED');
    expect((await attempts(o.id))[0].status).toBe('PAID_LATE');
  });

  it('gives a late payment back when the price has gone up', async () => {
    const o = await order(s, me);
    await s.payments.startEzone(me, o.id);
    await rewind(s, o.id, 15);
    await s.payments.runDue();
    await s.rates.setManually(12_400_000n, 'test');
    s.sim.pay(await reference(s, o.id));
    await makeDue(o.id);
    const bought = s.supplier.purchases;
    await s.payments.runDue();
    await s.fulfillment.runDue();
    await s.rates.setManually(11_500_000n, 'test');
    expect(s.supplier.purchases).toBe(bought);
    expect((await s.orders.view(me, o.id)).items[0]!.status).toBe('REFUND_PENDING');
  });

  it('gives back the second payment when an old link is paid too', async () => {
    const o = await order(s, me);
    await s.payments.startEzone(me, o.id);
    const first = await reference(s, o.id);
    await rewind(s, o.id, 15);
    await s.payments.runDue();
    await s.payments.startEzone(me, o.id);
    s.sim.pay(await reference(s, o.id));
    s.sim.pay(first);
    const bought = s.supplier.purchases;
    await makeDue(o.id);
    await s.payments.runDue();
    await makeDue(o.id);
    await s.payments.runDue();
    await s.fulfillment.runDue();
    expect(s.supplier.purchases - bought).toBe(1);
    expect((await attempts(o.id)).map(a => a.status).filter(x => x === 'PAID_DUPLICATE')).toHaveLength(1);
    const refunds = await s.db.query('SELECT amount_minor FROM refunds WHERE order_id=$1', [o.id]);
    expect(refunds).toEqual([{ amount_minor: BigInt(o.totalMinor) }]);
  });

  it('expires an order that never reached payment', async () => {
    const o = await order(s, me);
    await rewind(s, o.id, 15);
    await s.payments.expireAbandoned();
    expect((await s.orders.view(me, o.id)).status).toBe('EXPIRED');
  });
});

describe('store balance and refunds', () => {
  const refunded = async (who: Session) => {
    const o = await order(s, who);
    const { paymentId } = await s.payments.startEzone(who, o.id);
    s.sim.pay(await reference(s, o.id));
    s.supplier.fault = 'reject';
    await s.payments.confirm(paymentId);
    await s.fulfillment.runDue();
    s.supplier.fault = 'none';
    return o;
  };

  it('returns undelivered money to the balance once, and it can buy another card', async () => {
    const who = await member(s, '+218921111111');
    const o = await refunded(who);
    expect((await s.orders.view(who, o.id)).items[0]!.status).toBe('REFUND_PENDING');
    const both = await Promise.allSettled([s.orders.chooseRefund(who, o.id, 'BALANCE'), s.orders.chooseRefund(who, o.id, 'BALANCE')]);
    expect(both.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(await s.payments.balance(who)).toBe(BigInt(o.totalMinor));

    const [a, b] = [await order(s, who), await order(s, who)];
    const pays = await Promise.allSettled([s.payments.payWithBalance(who, a.id), s.payments.payWithBalance(who, b.id)]);
    expect(pays.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(await s.payments.balanceView(who)).toMatchObject({ minor: 0, moves: [{ kind: 'PURCHASE', minor: -o.totalMinor }, { kind: 'REFUND', minor: o.totalMinor, order: o.number }] });
  });

  it('cannot send the same money back twice by changing the choice', async () => {
    const who = await member(s, '+218921111112');
    const o = await refunded(who);
    expect((await s.orders.view(who, o.id)).refund).toEqual({ chooseMinor: o.totalMinor, sendingMinor: 0 });
    await s.orders.chooseRefund(who, o.id, 'GATEWAY');
    expect((await s.orders.view(who, o.id)).refund).toEqual({ chooseMinor: 0, sendingMinor: o.totalMinor });
    await expect(s.orders.chooseRefund(who, o.id, 'BALANCE')).rejects.toMatchObject({ code: 'NOTHING_TO_REFUND' });
    expect(await s.payments.balance(who)).toBe(0n);
  });

  it('needs a verified number', async () => {
    const o = await refunded(me);
    await expect(s.orders.chooseRefund(me, o.id, 'BALANCE')).rejects.toMatchObject({ code: 'LOGIN_REQUIRED' });
    await expect(s.payments.payWithBalance(me, o.id)).rejects.toMatchObject({ code: 'LOGIN_REQUIRED' });
  });

  it('turns an open Ezone link off before taking the balance', async () => {
    const who = await member(s, '+218921111113');
    await s.orders.chooseRefund(who, (await refunded(who)).id, 'BALANCE');
    const o = await order(s, who);
    await s.payments.startEzone(who, o.id);
    await s.payments.payWithBalance(who, o.id);
    expect(s.sim.byReference(await reference(s, o.id))!.isEnabled).toBe(false);
    await s.fulfillment.runDue();
    expect(await s.orders.view(who, o.id)).toMatchObject({ status: 'COMPLETED', paidMethod: 'رصيد ليبتس كارد' });
  });
});

describe('limits and switches', () => {
  it('stops at the daily limits', async () => {
    const o = await order(s, me);
    const { paymentId } = await s.payments.startEzone(me, o.id);
    s.sim.pay(await reference(s, o.id));
    await s.payments.confirm(paymentId);
    await setSettings(s.db, 'sales', { guestDailyLimitMinor: o.totalMinor + 1000 }, 'test');
    await expect(order(s, me)).rejects.toMatchObject({ code: 'DAILY_LIMIT' });
    await setSettings(s.db, 'sales', { guestDailyLimitMinor: null, storeDailyCapMinor: 1000 }, 'test');
    await expect(order(s, me)).rejects.toMatchObject({ code: 'STORE_CAP' });
    await setSettings(s.db, 'sales', { storeDailyCapMinor: null }, 'test');
  });
  it('closes payments from the switch', async () => {
    const o = await order(s, me);
    await setSettings(s.db, 'sales', { ezoneOpen: false }, 'test');
    await expect(s.payments.startEzone(me, o.id)).rejects.toMatchObject({ code: 'PAYMENT_UNAVAILABLE' });
    await setSettings(s.db, 'sales', { ezoneOpen: true }, 'test');
  });
});

it('ends with books that explain every dinar', async () => {
  for (let i = 0; i < 5; i++) await s.fulfillment.runDue();
  const books = await booksAreClean(s);
  const owed = await s.db.one<{ t: string }>(`SELECT coalesce(sum(amount_minor),0)::text t FROM refunds WHERE status='PENDING'`);
  expect(BigInt(books['liability:refunds LYD'] ?? '0')).toBe(-BigInt(owed!.t));
  expect(BigInt(books['liability:orders LYD'] ?? '0')).toBe(0n); // nobody paid without a card or a refund
  const spent = await s.db.one<{ t: string }>(`SELECT sum(cost_cents)::text t FROM fulfillments WHERE status='DELIVERED'`);
  expect(BigInt(books['asset:supplier:simulated USD']!)).toBe(-BigInt(spent!.t));
  expect(1_000_000n - s.supplier.balanceCents).toBe(BigInt(spent!.t));
});
