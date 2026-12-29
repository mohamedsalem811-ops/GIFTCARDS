import { describe, expect, it } from 'vitest';
import { costInLyd, costOfFace, decideRate, feeOf, rateAge, sellPrice } from '../src/pricing.js';

const rule = { marginBps: 400, feeBps: 100, bufferBps: 100 };

describe('price', () => {
  it('covers cost, buffer, fee and margin, rounded up to half a dinar', () => {
    // 9.70 USD x 11.5 = 111.55, +1% = 112.6655, / 0.95 = 118.595 -> 119.00
    expect(sellPrice(970n, 11_500_000n, rule)).toBe(119_000n);
  });
  it('never earns less than the margin that was set', () => {
    for (let cost = 1n; cost < 20_000n; cost += 37n) {
      const price = sellPrice(cost, 11_373_219n, rule);
      expect(price % 500n).toBe(0n);
      const left = price - feeOf(price, 100) - costInLyd(cost, 11_373_219n);
      expect(left * 10000n).toBeGreaterThanOrEqual(price * 399n);
    }
  });
  it('refuses impossible input', () => {
    expect(() => sellPrice(0n, 1n, rule)).toThrow();
    expect(() => sellPrice(1n, 1n, { marginBps: 9900, feeBps: 100, bufferBps: 0 })).toThrow();
  });
  it('rounds the supplier cost up to the cent', () => {
    expect(costOfFace(500n, '0.97000000')).toBe(485n);
    expect(costOfFace(101n, '0.97')).toBe(98n);
    expect(() => costOfFace(1n, 'abc')).toThrow();
  });
});

describe('rate', () => {
  const s = { maxDropBps: 300, maxRiseBps: 1000 };
  it('follows normal moves', () => {
    expect(decideRate(11_800_000n, 11_500_000n, 11_500_000n, s)).toBe('APPLY');
    expect(decideRate(11_400_000n, 11_500_000n, 11_500_000n, s)).toBe('APPLY');
  });
  it('keeps the old price on a big drop, also when it comes in small steps', () => {
    expect(decideRate(10_000_000n, 11_500_000n, 11_500_000n, s)).toBe('HOLD_OLD_PRICE');
    expect(decideRate(11_100_000n, 11_200_000n, 11_500_000n, s)).toBe('HOLD_OLD_PRICE');
  });
  it('stops sales on a wild rise or a zero', () => {
    expect(decideRate(115_000_000n, 11_500_000n, 11_500_000n, s)).toBe('PAUSE_SALES');
    expect(decideRate(0n, 11_500_000n, 11_500_000n, s)).toBe('PAUSE_SALES');
  });
  it('gets old', () => {
    const a = { warnAfterHours: 24, stopAfterHours: 36 };
    expect([rateAge(1, a), rateAge(25, a), rateAge(36, a)]).toEqual(['OK', 'WARN', 'PAUSE_SALES']);
  });
});
