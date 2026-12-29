import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ useWindowDimensions: () => ({ width: 390, height: 844 }) }));
const { BROWSE, COLUMN, RAIL, layout } = await import('../src/lib/screen');

describe('one layout for phones, tablets and shared screens', () => {
  it('keeps a phone as it was: full width, two tiles in a row', () => {
    const s = layout(390, true);
    expect(s.wide).toBe(false);
    expect(s.side(COLUMN)).toBe(16);
    expect(s.grid(BROWSE, 168)).toMatchObject({ n: 2, w: 173, inner: 358 });
  });

  it('moves the tabs to the side on a tablet and fits more tiles', () => {
    const upright = layout(820, true), turned = layout(1180, true);
    expect(upright.width).toBe(820 - RAIL);
    expect(upright.grid(BROWSE, 168).n).toBe(3);
    expect(turned.grid(BROWSE, 168).n).toBe(5);
  });

  it('never lets a row of tiles be wider than the page', () => {
    for (let full = 320; full <= 1400; full += 7) for (const tabs of [true, false]) {
      const s = layout(full, tabs), g = s.grid(BROWSE, 168);
      expect(g.w * g.n + g.gap * (g.n - 1)).toBeLessThanOrEqual(g.inner);
      expect(g.inner + s.side(BROWSE) * 2).toBe(s.width);
      expect(g.inner).toBeLessThanOrEqual(BROWSE - 32);
    }
  });

  it('keeps forms and reading pages in a middle column', () => {
    expect(layout(1366).side(COLUMN)).toBe((1366 - COLUMN) / 2 + 16);
    expect(1366 - layout(1366).side(COLUMN) * 2).toBe(COLUMN - 32);
  });

  it('lays a tablet out like a phone when it shares the screen', () => {
    expect(layout(375, true)).toMatchObject({ wide: false, width: 375 });
  });
});
