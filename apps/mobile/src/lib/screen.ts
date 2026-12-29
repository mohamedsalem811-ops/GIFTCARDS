import { useWindowDimensions } from 'react-native';

/** Width of the side bar that replaces the bottom tabs on tablets. */
export const RAIL = 88;
/** Widest a reading or form page gets, and widest a browsing page gets. Both include 16 of padding on each side. */
export const COLUMN = 680;
export const BROWSE = 1040;

/**
 * Phones, tablets, and a tablet sharing its screen with another app all use the same pages.
 * Only the width decides: a narrow window on a tablet is laid out like a phone.
 */
export function layout(full: number, tabs = false) {
  const wide = full >= 700;
  const width = full - (wide && tabs ? RAIL : 0);
  /** Padding that keeps a page of at most `max` in the middle. */
  const side = (max: number) => Math.max(16, Math.round((width - max) / 2) + 16);
  /** How many tiles of at least `min` fit in one row of a page, and how wide each is. */
  const grid = (max: number, min: number, gap = 12) => {
    const inner = width - side(max) * 2;
    const n = Math.max(2, Math.floor((inner + gap) / (min + gap)));
    return { n, w: Math.floor((inner - gap * (n - 1)) / n), gap, inner };
  };
  return { wide, width, side, grid };
}

export function useScreen(tabs = false) {
  const { width, height } = useWindowDimensions();
  return { ...layout(width, tabs), height };
}
