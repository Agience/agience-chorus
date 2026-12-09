// While a search is in flight the panel says what it is searching for, never "Nothing here yet".
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

import { SearchPanel } from '../SearchPanel';

const { searchGlobalMock } = vi.hoisted(() => ({ searchGlobalMock: vi.fn() }));

vi.mock('../../../api/search', () => ({
  searchGlobal: (...a: unknown[]) => searchGlobalMock(...a),
  searchWorkspace: vi.fn(),
  searchCollection: vi.fn(),
}));

vi.mock('@/context/shortcuts/useShortcuts', () => ({
  useShortcuts: () => ({ registerShortcut: () => () => {} }),
}));

describe('SearchPanel while a search runs', () => {
  it('reads "Searching for <query>…" until the answer comes', async () => {
    vi.useFakeTimers();
    try {
      let answer: (v: unknown) => void = () => {};
      searchGlobalMock.mockReturnValue(new Promise((r) => { answer = r; }));
      render(<SearchPanel artifacts={[]} />);
      expect(screen.getByText('Nothing here yet')).toBeTruthy();

      fireEvent.change(screen.getByPlaceholderText('Find something...'), { target: { value: 'pilot plan' } });
      await act(async () => { vi.advanceTimersByTime(300); });
      expect(screen.getByTestId('search-searching')).toHaveTextContent('Searching for "pilot plan"…');
      expect(screen.queryByText('Nothing here yet')).toBeNull();

      await act(async () => { answer({ hits: [], total: 0, query_text: 'pilot plan', from: 0, size: 100 }); });
      expect(screen.queryByTestId('search-searching')).toBeNull();
      expect(screen.getByText('No results for "pilot plan"')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
