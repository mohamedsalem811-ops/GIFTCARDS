import { describe, expect, it } from 'vitest';
import { cardPath, day, digits, face, logoSize, lyd, plain, pushTarget, season } from '../src/lib/format';

describe('app formatting', () => {
  it('writes dinars with two decimals and commas', () => {
    expect(lyd(61500)).toBe('61.50');
    expect(lyd(1229000)).toBe('1,229.00');
    expect(lyd(0)).toBe('0.00');
    expect(lyd(1234567890)).toBe('1,234,567.89');
  });
  it('writes card values without needless decimals', () => {
    expect(face(1000, 'USD')).toBe('10 USD');
    expect(face(150000, 'SAR')).toBe('1,500 SAR');
    expect(face(499, 'USD')).toBe('4.99 USD');
  });
  it('shows the day as it is in Libya', () => {
    expect(day('2026-12-29T10:00:00Z')).toBe('29 ديسمبر');
    expect(day('2026-12-31T22:30:00Z')).toBe('1 يناير');
  });
  it('picks the season by the date in Libya', () => {
    expect(season(new Date('2026-12-14T23:00:00Z'))).toBe('snow');
    expect(season(new Date('2026-12-14T21:00:00Z'))).toBe(null);
    expect(season(new Date('2027-01-05T12:00:00Z'))).toBe('snow');
    expect(season(new Date('2027-01-06T12:00:00Z'))).toBe(null);
    expect(season(new Date('2026-07-01T12:00:00Z'))).toBe('sea');
  });
  it('searches across the ways a word is written', () => {
    expect(plain('  أَلْعَاب ')).toBe('العاب');
    expect(plain('بطاقة')).toBe('بطاقه');
    expect(digits('٠٩١٢٣٤٥٦٧٨')).toBe('0912345678');
  });
  it('finds pictures and sizes logos', () => {
    expect(cardPath('ps')).toBe('/cards/ps.webp');
    expect(cardPath('u-abc')).toBe('/api/v1/images/u-abc');
    expect(cardPath(null)).toBe('/cards/none.webp');
    expect(logoSize('nope')).toBe(null);
    const s = logoSize('moamalat')!;
    expect(s.width).toBeLessThanOrEqual(72);
    expect(s.height).toBeLessThanOrEqual(36);
  });
  it('opens only our own screens from a notification', () => {
    const id = '0b8e5c1e-2f4a-4d6b-9a3c-1e2f3a4b5c6d';
    expect(pushTarget({ url: `/order/${id}` })).toBe(`/order/${id}`);
    expect(pushTarget({ url: '/account' })).toBe('/account');
    for (const bad of [null, {}, { url: 5 }, { url: 'https://evil.example' }, { url: `/order/${id}/../../pay/x` }, { url: '/order/1' }, { url: '//evil.example' }]) expect(pushTarget(bad)).toBe(null);
  });
});
