// The workspace tab list holds only tabs: each tab's close button is for the pointer and out of the
// Tab order, and Delete closes the focused tab from the keyboard.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import BrowserHeader from '../BrowserHeader';

const updatePreferences = vi.fn().mockResolvedValue(undefined);
const WORKSPACES = [
  { id: 'ws-1', name: 'Inbox' },
  { id: 'ws-2', name: 'Agience' },
];

vi.mock('../../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ createArtifact: vi.fn() }) }));
vi.mock('../../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({
    workspaces: WORKSPACES, activeWorkspace: WORKSPACES[0], setActiveWorkspaceId: vi.fn(),
    openWorkspaceTab: vi.fn(),
  }),
}));
vi.mock('../../../hooks/usePreferences', () => ({
  usePreferences: () => ({
    preferences: { browser: { dockedWorkspaceCardIds: ['ws-1', 'ws-2'] } },
    updatePreferences, isLoading: false,
  }),
}));
vi.mock('../../../api/collections', () => ({ listCollections: vi.fn().mockResolvedValue([]) }));

const header = () => render(
  <BrowserHeader activeSource={null} onToggleFilters={() => {}} filtersOpen={false} hasActiveFilter={false}
                 activeFilter="all" viewMode="grid" onViewModeChange={() => {}} />,
);

describe('the workspace tab list', () => {
  beforeEach(() => { updatePreferences.mockClear(); });

  it('exposes only tabs: the close buttons are hidden from assistive tech and out of the Tab order', () => {
    header();
    const list = screen.getByRole('tablist', { name: 'Workspaces' });
    const exposed = Array.from(list.querySelectorAll<HTMLElement>('button'))
      .filter(b => b.getAttribute('aria-hidden') !== 'true');
    expect(exposed.every(b => b.getAttribute('role') === 'tab')).toBe(true);
    for (const close of Array.from(list.querySelectorAll<HTMLElement>('button[aria-hidden="true"]'))) {
      expect(close.tabIndex).toBe(-1);
    }
  });

  it('closes the focused tab on Delete', () => {
    header();
    const tab = screen.getByRole('tab', { name: 'Agience' });
    tab.focus();
    fireEvent.keyDown(tab, { key: 'Delete' });
    expect(updatePreferences).toHaveBeenCalledWith({ browser: { dockedWorkspaceCardIds: ['ws-1'] } });
  });
});
