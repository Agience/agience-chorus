// A state chip that is on can be turned off when its count drops to 0 (an archived artifact
// restored while Show: Archived is on). One that is off with nothing to show cannot be turned on.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import FilterChips from '../FilterChips';

function chips(active: string[], onStateToggle = vi.fn()) {
  render(
    <FilterChips chips={[{ key: 'archived', label: 'Archived', count: 0 }]} kinds={[]}
      activeStates={new Set(active)} activeContentTypes={new Set()} hiddenContentTypes={new Set()}
      onStateToggle={onStateToggle} onContentTypeToggle={() => {}} onHiddenContentTypeToggle={() => {}}
      onClearAll={() => {}} />,
  );
  return { chip: screen.getByRole('button', { name: /Archived/ }) as HTMLButtonElement, onStateToggle };
}

describe('a state chip at a count of 0', () => {
  it('can be turned off while it is on', () => {
    const { chip, onStateToggle } = chips(['archived']);
    expect(chip.disabled).toBe(false);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chip);
    expect(onStateToggle).toHaveBeenCalledWith('archived');
  });

  it('cannot be turned on while it is off', () => {
    const { chip } = chips([]);
    expect(chip.disabled).toBe(true);
    expect(chip.getAttribute('aria-pressed')).toBe('false');
  });
});
