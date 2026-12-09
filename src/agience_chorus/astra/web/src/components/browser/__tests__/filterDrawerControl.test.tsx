// B-5846: the filter drawer had no control to open it, so Sort and View were out of reach.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import BrowserHeader from '../BrowserHeader';

vi.mock('../../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ createArtifact: vi.fn() }) }));
vi.mock('../../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: [{ id: 'ws-1', name: 'Inbox' }], activeWorkspace: { id: 'ws-1', name: 'Inbox' },
                          setActiveWorkspaceId: vi.fn(), openWorkspaceTab: vi.fn() }),
}));
vi.mock('../../../hooks/usePreferences', () => ({
  usePreferences: () => ({ preferences: {}, updatePreferences: vi.fn(), isLoading: false }),
}));
vi.mock('../../../api/collections', () => ({ listCollections: vi.fn().mockResolvedValue([]) }));

function header(filtersOpen: boolean, onToggleFilters = vi.fn()) {
  render(
    <BrowserHeader activeSource={null} onToggleFilters={onToggleFilters} filtersOpen={filtersOpen}
                   hasActiveFilter={false} activeFilter="all" viewMode="grid" onViewModeChange={() => {}} />,
  );
  return onToggleFilters;
}

describe('the filter drawer control', () => {
  it('is a named button that opens the drawer it controls', () => {
    const toggle = header(false);
    const button = screen.getByRole('button', { name: 'Filters' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', 'filter-bar');
    fireEvent.click(button);
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('says the drawer is open while it is', () => {
    header(true);
    expect(screen.getByRole('button', { name: 'Filters' })).toHaveAttribute('aria-expanded', 'true');
  });
});
