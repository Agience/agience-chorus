import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const searchGlobal = vi.fn();
vi.mock('../../hooks/useContainerView', () => ({ useContainerView: (_c: string, _ch: unknown, held: unknown[]) => ({ view: { artifacts: held }, reload: () => undefined }) }));
vi.mock('../../api/search', () => ({ searchGlobal: (r: unknown) => searchGlobal(r), searchWorkspace: vi.fn() }));
vi.mock('../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ artifacts: [] }) }));
vi.mock('../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: [], activeWorkspace: { id: 'k', name: 'Kitchen' },
                          activeWorkspaceId: 'k', setActiveWorkspaceId: () => undefined }),
}));
vi.mock('../../registry/content-types', () => {
  const note = { id: 'note', content_type: 'text/markdown', label: 'Note', color: '#1D4ED8' };
  return { getSearchableTypes: () => [note], getContentType: () => note };
});

import PhoneFacet from '../PhoneFacet';

// The phone's Search says what the desktop's search panel says: the query while it runs, and when
// nothing matches, the query, where it looked and where else to look.
describe('a phone search that finds nothing', () => {
  it('names the query while it runs, then says no results for it, where it looked, and a hint', async () => {
    let answer: (r: unknown) => void = () => undefined;
    searchGlobal.mockReturnValue(new Promise((r) => { answer = r; }));
    render(<PhoneFacet />);
    fireEvent.click(screen.getByRole('button', { name: /^Search$/ }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search everything you can read' }), { target: { value: 'zqxv' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(screen.getByText('Searching for "zqxv"…')).toBeTruthy();

    answer({ artifacts: [] });
    expect(await screen.findByText('No results for "zqxv"')).toBeTruthy();
    expect(screen.getByText('Nothing in your workspaces and collections matches "zqxv".')).toBeTruthy();
    expect(screen.getByTestId('search-no-results-hint').textContent)
      .toBe('Search reaches only what you can open. Try other words, or fewer.');
    expect(screen.queryByText('Nothing found.')).toBeNull();
  });
});
