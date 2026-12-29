import { describe, expect, it } from 'vitest';
import { face, lyd, region, season } from '../lib/format.js';

describe('what the customer reads', () => {
  it('writes money without losing a coin', () => {
    expect(lyd(119_000)).toBe('119.00');
    expect(lyd(1_186_500)).toBe('1,186.50');
    expect(lyd(500)).toBe('0.50');
    expect(face(1000, 'USD')).toBe('10 USD');
  });

  it('still names a region it does not know', () => {
    expect(region('TR')).toEqual({ name: 'TR', account: '', flag: null });
  });

  it('starts and ends the seasons by the date in Libya', () => {
    const at = (iso: string) => season(new Date(iso), undefined);
    expect(at('2026-12-14T21:59:00Z')).toBeNull();
    expect(at('2026-12-14T22:00:00Z')).toBe('snow');
    expect(at('2027-01-05T21:59:00Z')).toBe('snow');
    expect(at('2027-01-05T22:00:00Z')).toBeNull();
    expect(at('2027-05-31T22:00:00Z')).toBe('sea');
    expect(at('2027-08-31T22:00:00Z')).toBeNull();
    expect(season(new Date('2027-03-01'), 'sea')).toBe('sea');
    expect(season(new Date('2027-12-25'), '')).toBeNull();
  });
});
