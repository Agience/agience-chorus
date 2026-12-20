import { describe, expect, it } from 'vitest';

import { CONTENT_TYPES } from '../../registry/content-types';
import { BADGE_CONTRAST, badgeColors, contrast } from '../type-colors';

// A type badge is its type colour on a tint of itself: its text keeps WCAG 1.4.3 contrast for every type.
describe('a type badge reads on its tint', () => {
  it('measures the contrast of known pairs', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  it('keeps 4.5:1 for every registered type colour', () => {
    const colours = [...new Set(CONTENT_TYPES.map((t) => t.color))];
    expect(colours.length).toBeGreaterThan(5);
    for (const c of colours) {
      const b = badgeColors(c);
      expect(contrast(b.color, b.background), c).toBeGreaterThanOrEqual(BADGE_CONTRAST);
    }
  });

  it('keeps a colour that already reads, and darkens one that does not', () => {
    expect(badgeColors('#1D4ED8').color).toBe('#1d4ed8');
    const light = badgeColors('#F59E0B');
    expect(light.color).not.toBe('#f59e0b');
    expect(contrast(light.color, light.background)).toBeGreaterThanOrEqual(BADGE_CONTRAST);
  });

  it('reads a colour that is no hex as dark ink', () => {
    const b = badgeColors('teal');
    expect(contrast(b.color, b.background)).toBeGreaterThanOrEqual(BADGE_CONTRAST);
  });
});
