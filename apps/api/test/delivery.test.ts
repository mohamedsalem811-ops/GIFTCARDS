import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Session } from '../src/auth.js';
import { rateState } from '../src/rates.js';
import { setSettings } from '../src/settings.js';
import { card, openShop, order, reference, type Shop, visitor } from './shop.js';

let s: Shop;
let me: Session;
beforeAll(async () => { s = await openShop(); });
afterAll(() => s?.close());
beforeEach(async () => { me = await visitor(s); s.supplier.fault = 'none'; });

async function paid(who = me, slug = 'playstation-us', usd = 10) {
  const o = await order(s, who, slug, usd);
  const { paymentId } = await s.payments.startEzone(who, o.id);
  s.sim.pay(await reference(s, o.id));
  await s.payments.confirm(paymentId);
  return o;
}
const again = (id: string) => s.db.query('UPDATE order_items SET next_run_at=now() WHERE order_id=$1', [id]);
const itemStatus = async (id: string) => (await s.orders.view(me, id)).items[0]!.status;

describe('delivery', () => {
  it('never buys twice when the supplier answer is lost', async () => {
    const o = await paid();
    const before = s.supplier.purchases;
    s.supplier.fault = 'reply-lost';
    await s.fulfillment.runDue();
    expect(await itemStatus(o.id)).toBe('PROCESSING');
    s.supplier.fault = 'none';
    await again(o.id);
    await s.fulfillment.runDue();
    expect(await itemStatus(o.id)).toBe('DELIVERED');
    expect(s.supplier.purchases - before).toBe(1);
  });

  it('survives a supplier outage without refunding', async () => {
    const o = await paid();
    const before = s.supplier.purchases;
    s.supplier.fault = 'down';
    for (let i = 0; i < 3; i++) { await again(o.id); await s.fulfillment.runDue(); }
    expect(await itemStatus(o.id)).toBe('PROCESSING');
    s.supplier.fault = 'none';
    await again(o.id);
    await s.fulfillment.runDue();
    expect(await itemStatus(o.id)).toBe('DELIVERED');
    expect(s.supplier.purchases - before).toBe(1);
  });

  it('is picked up by another worker after a crash in the middle of buying', async () => {
    const o = await paid();
    const before = s.supplier.purchases;
    // The first worker bought the code and died before saving it.
    const f = await s.db.one(
      `INSERT INTO fulfillments(item_id, supplier, sku) SELECT id,'simulated','PSN-US-10' FROM order_items WHERE order_id=$1 RETURNING reference`, [o.id]);
    await s.supplier.purchase(f.reference, { sku: 'PSN-US-10', faceMinor: 1000n });
    await s.db.query(`UPDATE order_items SET status='PROCESSING', next_run_at=now()+interval '150 seconds' WHERE order_id=$1`, [o.id]);
    await s.fulfillment.runDue();
    expect(await itemStatus(o.id)).toBe('PROCESSING'); // still inside the first worker's time
    await again(o.id);
    await s.fulfillment.runDue();
    expect(await itemStatus(o.id)).toBe('DELIVERED');
    expect(s.supplier.purchases - before).toBe(1);
  });

  it('waits for a supplier that is still working, and tells the customer after 30 minutes', async () => {
    const o = await paid();
    s.supplier.fault = 'processing';
    await s.fulfillment.runDue();
    await s.db.query(`UPDATE fulfillments SET created_at=now()-interval '31 minutes' WHERE item_id=$1`, [o.items[0]!.id]);
    await again(o.id);
    await s.fulfillment.runDue();
    expect((await s.db.one('SELECT attention FROM orders WHERE id=$1', [o.id]))!.attention).toBe('SUPPLIER_NO_ANSWER');
    const f = await s.db.one('SELECT reference FROM fulfillments WHERE item_id=$1', [o.items[0]!.id]);
    s.supplier.finish(f.reference);
    await again(o.id);
    await s.fulfillment.runDue();
    expect(await itemStatus(o.id)).toBe('DELIVERED');
  });

  it('gives one last code to one of a hundred buyers', async () => {
    const c = await card(s, 'spotify-us', 30);
    await s.fulfillment.stockCode(c.variantId, 3000n, { code: 'LAST-ONE' }, 2940n);
    const people = await Promise.all(Array.from({ length: 100 }, () => visitor(s)));
    const orders = await Promise.all(people.map(p => order(s, p, 'spotify-us', 30)));
    const held = await s.db.query(`SELECT item_id FROM vault_codes WHERE status='RESERVED'`);
    expect(orders).toHaveLength(100);
    expect(held).toHaveLength(1);
  });

  it('gives refund choice when nobody can supply, and only for that card', async () => {
    const o = await paid();
    s.supplier.fault = 'reject';
    await s.fulfillment.runDue();
    expect(await itemStatus(o.id)).toBe('REFUND_PENDING');
    expect((await s.orders.view(me, o.id)).status).toBe('COMPLETED');
  });

  it('uses the second supplier when the first refuses, but never at a loss', async () => {
    const c = await card(s, 'steam-us', 50);
    await s.suppliers.sync('backup');
    await s.db.query(`UPDATE suppliers SET priority=2 WHERE code='backup'`);
    await s.suppliers.map('backup', 'STEAM-US-50', c.variantId, 'test');
    const first = await paid(me, 'steam-us', 50);
    s.supplier.fault = 'reject';
    await s.fulfillment.runDue();
    expect(await itemStatus(first.id)).toBe('DELIVERED');
    expect(s.backup.purchases).toBe(1);

    s.supplier.fault = 'none';
    await s.db.query(`UPDATE supplier_items SET cost_ratio=1.2 WHERE supplier='backup'`);
    const second = await paid(me, 'steam-us', 50);
    s.supplier.fault = 'reject';
    await s.fulfillment.runDue();
    expect(await itemStatus(second.id)).toBe('REFUND_PENDING');
    expect(s.backup.purchases).toBe(1);
  });

  it('waits, and does not refund, while buying is switched off', async () => {
    const o = await paid();
    await setSettings(s.db, 'sales', { supplierOpen: false }, 'test');
    await s.fulfillment.runDue();
    expect(await itemStatus(o.id)).toBe('PROCESSING');
    await setSettings(s.db, 'sales', { supplierOpen: true }, 'test');
    await again(o.id);
    await s.fulfillment.runDue();
    expect(await itemStatus(o.id)).toBe('DELIVERED');
  });

  it('messages the customer once, without the code', async () => {
    s.texts.length = 0;
    const o = await paid();
    await s.fulfillment.runDue();
    await Promise.all([s.notifications.runDue(), s.notifications.runDue()]);
    const mine = s.texts.filter(t => t.text.includes(o.number));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.text).not.toContain('TEST-');
  });
});

describe('supplier catalogue', () => {
  it('ignores an empty reply', async () => {
    s.supplier.fault = 'empty-catalog';
    expect(await s.suppliers.sync('simulated')).toMatchObject({ ok: false });
    expect((await card(s, 'playstation-us', 10)).priceMinor).toBeGreaterThan(0);
  });

  it('follows a higher cost at once, and holds a big fall for a person', async () => {
    const item = s.supplier.items.get('PSN-US-20')!;
    const old = (await card(s, 'playstation-us', 20)).priceMinor;
    item.costRatio = '0.99';
    await s.suppliers.sync('simulated');
    const up = (await card(s, 'playstation-us', 20)).priceMinor;
    expect(up).toBeGreaterThan(old);
    item.costRatio = '0.5';
    await s.suppliers.sync('simulated');
    expect((await card(s, 'playstation-us', 20)).priceMinor).toBe(up);
    await s.suppliers.approveCost('simulated', 'PSN-US-20', '0.5', 'test');
    expect((await card(s, 'playstation-us', 20)).priceMinor).toBeLessThan(old);
    item.costRatio = '0.97';
    await s.suppliers.sync('simulated');
  });

  it('will not link a card to one of another value', async () => {
    const c = await card(s, 'playstation-us', 10);
    await expect(s.suppliers.map('simulated', 'PSN-US-20', c.variantId, 'test')).rejects.toMatchObject({ code: 'MAPPING_MISMATCH' });
  });

  it('stops selling when the supplier has been silent too long', async () => {
    await s.db.query(`UPDATE suppliers SET last_sync_ok_at=now()-interval '7 hours'`);
    expect((await card(s, 'playstation-us', 10)).priceMinor).toBeNull();
    await s.suppliers.syncAll();
    expect((await card(s, 'playstation-us', 10)).priceMinor).not.toBeNull();
  });
});

describe('sakk rate', () => {
  it('moves prices, holds a crash, and stops on a wild rise until a person decides', async () => {
    const start = (await card(s, 'playstation-us', 100)).priceMinor;
    expect(await s.rates.submit('test', 11_800_000n, new Date())).toBe('APPLIED');
    const up = (await card(s, 'playstation-us', 100)).priceMinor;
    expect(up).toBeGreaterThan(start);
    expect(await s.rates.submit('test', 9_000_000n, new Date())).toBe('HELD');
    expect((await card(s, 'playstation-us', 100)).priceMinor).toBe(up);
    expect(await s.rates.submit('test', 118_000_000n, new Date())).toBe('PAUSED');
    expect((await rateState(s.db)).reason).toBe('RATE_PAUSED');
    await expect(order(s, me)).rejects.toBeTruthy();
    await s.rates.setManually(11_500_000n, 'test');
    expect((await card(s, 'playstation-us', 100)).priceMinor).toBe(start);
  });

  it('ignores an older reading and refuses one from the future', async () => {
    expect(await s.rates.submit('test', 11_600_000n, new Date(Date.now() - 86_400_000))).toBe('IGNORED');
    await expect(s.rates.submit('test', 11_600_000n, new Date(Date.now() + 86_400_000))).rejects.toThrow('future');
  });

  it('stops sales when the rate is too old', async () => {
    await s.db.query(`UPDATE fx_rates SET observed_at=now()-interval '37 hours'`);
    expect((await rateState(s.db)).reason).toBe('RATE_TOO_OLD');
    await s.rates.setManually(11_500_000n, 'test');
    expect((await rateState(s.db)).reason).toBeNull();
  });
});
