import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { SearchPanel } from '../SearchPanel';
import type { SearchResponse } from '../../../api/types/search';

vi.mock('../../browser/AdvancedSearch', () => ({
  default: (props: { onResults?: (r: SearchResponse) => void; onClear?: () => void }) => (
    <div>
      <button type="button" onClick={() => props.onResults?.({ hits: [], total: 0, query_text: 'pilot plan', from: 0, size: 100 })}>
        search
      </button>
      <button type="button" onClick={() => props.onClear?.()}>clear</button>
    </div>
  ),
}));

describe('SearchPanel empty state', () => {
  it('names what was searched and where when nothing matches, and forgets it on clear', () => {
    render(<SearchPanel artifacts={[]} />);
    expect(screen.getByText('Nothing here yet')).toBeTruthy();

    fireEvent.click(screen.getByText('search'));
    expect(screen.getByText('No results for "pilot plan"')).toBeTruthy();
    expect(screen.getByText('Nothing in your workspaces and collections matches "pilot plan".')).toBeTruthy();
    expect(screen.getByTestId('search-no-results-hint').textContent)
      .toBe('Search reaches only what you can open. Try other words, or fewer.');

    fireEvent.click(screen.getByText('clear'));
    expect(screen.queryByText('No results for "pilot plan"')).toBeNull();
    expect(screen.getByText('Nothing here yet')).toBeTruthy();
  });

  it('points a search narrowed to collections at All', () => {
    render(<SearchPanel artifacts={[]} />);
    fireEvent.change(screen.getByLabelText('Search source scope'), { target: { value: 'collections' } });
    fireEvent.click(screen.getByText('search'));
    expect(screen.getByText('No results for "pilot plan"')).toBeTruthy();
    expect(screen.getByText('Nothing in your collections matches "pilot plan".')).toBeTruthy();
    expect(screen.getByTestId('search-no-results-hint').textContent)
      .toBe('Set Search in to All to look in your workspaces and collections both.');
  });
});
