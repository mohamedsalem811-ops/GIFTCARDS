import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Session } from '../src/auth.js';
import { booksAreClean, member, openShop, order, reference, type Shop } from './shop.js';

let s: Shop;
let n = 0;
beforeAll(async () => { s = await openShop(); });
afterAll(() => s?.close());
beforeEach(() => { s.supplier.fault = 'none'; });

const fresh = () => `+2189100${String(10000 + n++)}`;
const codeFor = (phone: string) => /\d{6}/.exec(s.texts.findLast(t => t.phone === phone)!.text)![0];
async function paid(who: Session) {
  const o = await order(s, who);
  const { paymentId } = await s.payments.startEzone(who, o.id);
  s.sim.pay(await reference(s, o.id));
  await s.payments.confirm(paymentId);
  return o;
}
/** Leaves the customer with a store balance: the supplier refuses, and the money goes to the balance. */
async function withBalance(who: Session) {
  s.supplier.fault = 'reject'; s.backup.fault = 'reject';
  const o = await paid(who);
  await s.fulfillment.runDue();
  s.supplier.fault = 'none'; s.backup.fault = 'none';
  await s.orders.chooseRefund(who, o.id, 'BALANCE');
  return Number(await s.payments.balance(who));
}

describe('deleting an account', () => {
  it('removes the number and every way in, and keeps the order for the books', async () => {
    const phone = fresh();
    const me = await member(s, phone);
    const o = await paid(me);
    await s.fulfillment.runDue();
    const token = `ExponentPushToken[${randomUUID().replaceAll('-', '')}]`;
    await s.push.register(me.customerId, token, 'ANDROID');
    expect(await s.auth.askToDelete(me)).toEqual({ balanceMinor: 0 });
    expect(s.texts.findLast(t => t.phone === phone)!.text).toContain('حذف حسابك');
    await s.auth.deleteAccount(me, codeFor(phone), 0);

    const row = await s.db.one<{ phone: string | null; deleted_at: Date | null }>('SELECT phone, deleted_at FROM customers WHERE id=$1', [me.customerId]);
    expect(row!.phone).toBeNull();
    expect(row!.deleted_at).toBeInstanceOf(Date);
    for (const table of ['sessions', 'push_devices', 'cart_items']) expect(await s.db.one(`SELECT 1 FROM ${table} WHERE customer_id=$1`, [me.customerId])).toBeNull();
    expect(await s.db.one('SELECT 1 FROM orders WHERE id=$1', [o.id])).toBeTruthy();
    // The same number starts again as a new, empty account.
    const again = await member(s, phone);
    expect(again.customerId).not.toBe(me.customerId);
    expect(await s.orders.list(again)).toEqual([]);
    await expect(s.orders.view(again, o.id)).rejects.toMatchObject({ status: 404 });
  });

  it('needs the code that was sent for deleting, not a login code or a wrong one', async () => {
    const phone = fresh();
    const me = await member(s, phone);
    await s.auth.requestCode(phone);
    await expect(s.auth.deleteAccount(me, codeFor(phone), 0)).rejects.toMatchObject({ code: 'WRONG_CODE' });
    await s.auth.askToDelete(me);
    const real = codeFor(phone);
    await expect(s.auth.deleteAccount(me, real === '000000' ? '000001' : '000000', 0)).rejects.toMatchObject({ code: 'WRONG_CODE' });
    // And a code sent for deleting does not sign anyone in.
    await expect(s.auth.verifyCode(phone, real, null)).rejects.toMatchObject({ code: 'WRONG_CODE' });
    expect((await s.db.one<{ phone: string }>('SELECT phone FROM customers WHERE id=$1', [me.customerId]))!.phone).toBe(phone);
  });

  it('waits while a card is on its way or money is not yet returned', async () => {
    const phone = fresh();
    const me = await member(s, phone);
    const o = await paid(me);
    s.supplier.fault = 'down'; s.backup.fault = 'down';
    await s.fulfillment.runDue();
    await expect(s.auth.askToDelete(me)).rejects.toMatchObject({ code: 'ACCOUNT_BUSY', status: 409 });
    s.supplier.fault = 'reject'; s.backup.fault = 'reject';
    await s.db.query('UPDATE order_items SET next_run_at=now() WHERE order_id=$1', [o.id]);
    await s.fulfillment.runDue();
    // The card could not be bought. The money waits for the customer's choice.
    await expect(s.auth.askToDelete(me)).rejects.toMatchObject({ code: 'ACCOUNT_BUSY' });
    await s.orders.chooseRefund(me, o.id, 'BALANCE');
    expect((await s.auth.askToDelete(me)).balanceMinor).toBeGreaterThan(0);
  });

  it('gives up exactly the balance the customer was shown, and the books still add up', async () => {
    const phone = fresh();
    const me = await member(s, phone);
    const balance = await withBalance(me);
    expect(balance).toBeGreaterThan(0);
    expect((await s.auth.askToDelete(me)).balanceMinor).toBe(balance);
    await expect(s.auth.deleteAccount(me, codeFor(phone), 0)).rejects.toMatchObject({ code: 'BALANCE_CHANGED', details: { balanceMinor: balance } });
    await s.auth.askToDelete(me);
    const closedBefore = BigInt((await booksAreClean(s))['liability:balance:closed LYD'] ?? '0');
    await s.auth.deleteAccount(me, codeFor(phone), balance);
    const books = await booksAreClean(s);
    expect(books[`liability:balance:${me.customerId} LYD`]).toBe('0');
    expect(BigInt(books['liability:balance:closed LYD']!) - closedBefore).toBe(BigInt(-balance));
    const total = await s.db.one<{ t: string }>(`SELECT coalesce(sum(e.minor),0)::text t FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id WHERE a.ccy='LYD'`);
    expect(total!.t).toBe('0');
  });

  it('is not for visitors without an account', async () => {
    const guest = (await s.auth.session(await s.auth.guest()))!;
    await expect(s.auth.askToDelete(guest)).rejects.toMatchObject({ code: 'LOGIN_REQUIRED' });
    await expect(s.auth.deleteAccount(guest, '123456', 0)).rejects.toMatchObject({ code: 'LOGIN_REQUIRED' });
  });
});
