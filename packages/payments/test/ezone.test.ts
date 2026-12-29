import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { evaluateLink, ezoneSignatureOk, includedMethods } from '../src/index.js';

const link = { orderReference: 'LC-1-1', amount: 119, currency: 'LYD', totalAmountPaid: 119 };

describe('is it paid', () => {
  it('only for our reference, currency and exact amount', () => {
    expect(evaluateLink(link, 'LC-1-1', 119_000n)).toBe('PAID');
    expect(evaluateLink({ ...link, currency: 1 }, 'LC-1-1', 119_000n)).toBe('PAID');
    expect(evaluateLink({ ...link, totalAmountPaid: 0 }, 'LC-1-1', 119_000n)).toBe('NOT_CONFIRMED');
    expect(evaluateLink({ ...link, totalAmountPaid: 11.9 }, 'LC-1-1', 119_000n)).toBe('MISMATCH');
    expect(evaluateLink({ ...link, totalAmountPaid: 238 }, 'LC-1-1', 119_000n)).toBe('MISMATCH');
    expect(evaluateLink(link, 'LC-2-1', 119_000n)).toBe('MISMATCH');
    expect(evaluateLink({ ...link, currency: 'USD' }, 'LC-1-1', 119_000n)).toBe('MISMATCH');
  });
});

describe('payment methods sent to Ezone', () => {
  const m = (id: number, over = {}) => ({ gatewayMethodId: id, currency: 'LYD', feeBps: 100, isEnabled: true, ...over });
  it('only enabled LYD methods with a known fee', () => {
    expect(includedMethods([m(1), m(2, { isEnabled: false }), m(3, { currency: 'USD' }), m(4, { feeBps: null }), m(5)])).toEqual([1, 5]);
  });
  it('never an empty list, which Ezone reads as all methods', () => {
    expect(() => includedMethods([m(1, { isEnabled: false })])).toThrow('NO_PAYMENT_METHOD');
  });
});

describe('signature', () => {
  const raw = Buffer.from('{"event":2}');
  const good = createHmac('sha256', 's').update(raw).digest('base64');
  it('accepts only the exact body and secret', () => {
    expect(ezoneSignatureOk(raw, good, 's')).toBe(true);
    expect(ezoneSignatureOk(Buffer.from('{"event":3}'), good, 's')).toBe(false);
    expect(ezoneSignatureOk(raw, good, 'other')).toBe(false);
    expect(ezoneSignatureOk(raw, undefined, 's')).toBe(false);
    expect(ezoneSignatureOk(raw, good, '')).toBe(false);
  });
});
