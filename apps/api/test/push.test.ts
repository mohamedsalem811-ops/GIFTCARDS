import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pushDevice } from '@leptis/contracts';
import { ExpoPush } from '../src/push.js';
import { basket, card, member, openShop, order, reference, type Shop, visitor } from './shop.js';

let s: Shop;
beforeAll(async () => { s = await openShop(); });
afterAll(() => s?.close());
beforeEach(() => { s.pushed.length = 0; s.gone.clear(); s.supplier.fault = 'none'; });

const address = () => `ExponentPushToken[${randomUUID().replaceAll('-', '')}]`;
async function buy(who: Awaited<ReturnType<typeof visitor>>, gift?: string) {
  const o = gift
    ? await s.orders.create(who, randomUUID(), { ...basket([await card(s, 'playstation-us', 10)]), gift: { phone: gift, message: '' } })
    : await order(s, who);
  const { paymentId } = await s.payments.startEzone(who, o.id);
  s.sim.pay(await reference(s, o.id));
  await s.payments.confirm(paymentId);
  await s.fulfillment.runDue();
  await s.notifications.runDue();
  return o;
}

describe('phone notifications', () => {
  it('tells the phone that bought the card, without the code, and opens the order', async () => {
    const me = await visitor(s);
    const phone = address();
    await s.push.register(me.customerId, phone, 'ANDROID');
    const o = await buy(me);
    const mine = s.pushed.filter(m => m.to === phone);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ title: 'بطاقتك جاهزة', url: `/order/${o.id}` });
    expect(JSON.stringify(mine)).not.toMatch(/TEST-/);
    // The text message still goes out.
    expect(s.texts.some(t => t.text.includes('بطاقتك جاهزة'))).toBe(true);
  });

  it('does not tell a stranger whose number was typed at checkout', async () => {
    const stranger = await member(s, '+218912345678');
    const theirs = address();
    await s.push.register(stranger.customerId, theirs, 'ANDROID');
    await buy(await visitor(s));
    expect(s.pushed.filter(m => m.to === theirs)).toHaveLength(0);
  });

  it('tells the person receiving a gift, on their own account, and not the buyer twice', async () => {
    const friend = await member(s, '+218923456789');
    const friendPhone = address();
    await s.push.register(friend.customerId, friendPhone, 'IOS');
    const me = await visitor(s);
    const mine = address();
    await s.push.register(me.customerId, mine, 'ANDROID');
    await buy(me, '+218923456789');
    expect(s.pushed.filter(m => m.to === friendPhone)).toMatchObject([{ title: 'وصلتك هدية', url: '/account' }]);
    expect(s.pushed.filter(m => m.to === mine).map(m => m.title)).toEqual(['بطاقتك جاهزة']);
  });

  it('follows the phone when a guest signs in, and stops after sign out moves it', async () => {
    const guest = await visitor(s);
    const phone = address();
    await s.push.register(guest.customerId, phone, 'ANDROID');
    const account = await member(s, '+218911111111', guest);
    const o = await buy(account);
    expect(s.pushed.filter(m => m.to === phone)).toMatchObject([{ url: `/order/${o.id}` }]);
    // Signing out: the app gives the same address under a new guest session.
    s.pushed.length = 0;
    await s.push.register((await visitor(s)).customerId, phone, 'ANDROID');
    await buy(account);
    expect(s.pushed.filter(m => m.to === phone)).toHaveLength(0);
  });

  it('says it once even when the text message has to be tried again', async () => {
    const me = await visitor(s);
    const phone = address();
    await s.push.register(me.customerId, phone, 'ANDROID');
    await buy(me);
    await s.db.query('UPDATE notifications SET sent_at=NULL, next_try_at=now()');
    await s.notifications.runDue();
    expect(s.pushed.filter(m => m.to === phone)).toHaveLength(1);
  });

  it('forgets an address the service says is gone, and keeps only the newest five', async () => {
    const me = await visitor(s);
    const dead = address();
    await s.push.register(me.customerId, dead, 'ANDROID');
    s.gone.add(dead);
    await buy(me);
    expect(await s.db.one('SELECT 1 FROM push_devices WHERE token=$1', [dead])).toBeNull();
    for (let i = 0; i < 7; i++) await s.push.register(me.customerId, address(), 'ANDROID');
    expect((await s.db.one<{ n: number }>('SELECT count(*)::int n FROM push_devices WHERE customer_id=$1', [me.customerId]))!.n).toBe(5);
  });

  it('removes only your own address', async () => {
    const me = await visitor(s), other = await visitor(s);
    const phone = address();
    await s.push.register(me.customerId, phone, 'ANDROID');
    await s.push.forget(other.customerId, phone);
    expect(await s.db.one('SELECT 1 FROM push_devices WHERE token=$1', [phone])).toBeTruthy();
    await s.push.forget(me.customerId, phone);
    expect(await s.db.one('SELECT 1 FROM push_devices WHERE token=$1', [phone])).toBeNull();
  });

  it('accepts only real addresses', () => {
    expect(pushDevice.safeParse({ token: address() }).success).toBe(true);
    expect(pushDevice.safeParse({ token: 'https://evil.example/x' }).success).toBe(false);
    expect(pushDevice.safeParse({ token: 'ExponentPushToken[]' }).success).toBe(false);
  });

  it('speaks to the push service the way it expects', async () => {
    const seen: { headers: Headers; body: { to: string; data: { url: string }; channelId: string }[] }[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      seen.push({ headers: new Headers(init.headers), body });
      return new Response(JSON.stringify({ data: body.map((_: unknown, i: number) => (i === 1 ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' })) }));
    }) as typeof fetch;
    try {
      const gone = await new ExpoPush('secret-token').send([{ to: 'a', title: 't', body: 'b', url: '/account' }, { to: 'b', title: 't', body: 'b', url: '/account' }]);
      expect(gone).toEqual(['b']);
      expect(seen[0]!.headers.get('authorization')).toBe('Bearer secret-token');
      expect(seen[0]!.body[0]).toMatchObject({ to: 'a', data: { url: '/account' }, channelId: 'orders' });
    } finally { globalThis.fetch = real; }
  });
});
