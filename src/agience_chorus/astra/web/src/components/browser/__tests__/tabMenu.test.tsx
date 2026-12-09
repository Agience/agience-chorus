// A workspace tab's menu: a right-click, or a long touch on a phone (which sends contextmenu), opens
// the tab's full name, Rename, Close tab and Delete workspace. The touch itself never deletes.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import BrowserHeader from '../BrowserHeader';

const WORKSPACES = [{ id: 'ws-1', name: 'Inbox' }, { id: 'ws-2', name: 'Untitled Workspace with a long name' }];
const updatePreferences = vi.fn();
vi.mock('../../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ createArtifact: vi.fn() }) }));
vi.mock('../../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: WORKSPACES, activeWorkspace: WORKSPACES[0],
                          setActiveWorkspaceId: vi.fn(), openWorkspaceTab: vi.fn() }),
}));
vi.mock('../../../hooks/usePreferences', () => ({
  usePreferences: () => ({ preferences: {}, updatePreferences, isLoading: false }),
}));
vi.mock('../../../api/collections', () => ({ listCollections: vi.fn().mockResolvedValue([]) }));

function header(props: { onDeleteWorkspace?: (id: string) => void; onRenameWorkspace?: (id: string, name: string) => void }) {
  render(
    <BrowserHeader activeSource={null} onToggleFilters={() => {}} filtersOpen={false} hasActiveFilter={false}
                   activeFilter="all" viewMode="grid" onViewModeChange={() => {}} {...props} />,
  );
  fireEvent.contextMenu(screen.getByRole('tab', { name: 'Untitled Workspace with a long name' }));
}

describe("a workspace tab's menu", () => {
  it('opens with the full name and Rename, Close tab and Delete, and asks nothing yet', () => {
    const onDeleteWorkspace = vi.fn();
    header({ onDeleteWorkspace });
    const menu = screen.getByRole('menu');
    expect(menu.textContent).toContain('Untitled Workspace with a long name');
    for (const name of ['Rename', 'Close tab', 'Delete workspace…']) {
      expect(screen.getByRole('menuitem', { name })).toBeTruthy();
    }
    expect(onDeleteWorkspace).not.toHaveBeenCalled();
  });

  it('deletes only when Delete workspace is chosen', () => {
    const onDeleteWorkspace = vi.fn();
    header({ onDeleteWorkspace });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete workspace…' }));
    expect(onDeleteWorkspace).toHaveBeenCalledWith('ws-2');
  });

  it('renames from the menu', () => {
    const onRenameWorkspace = vi.fn();
    header({ onRenameWorkspace });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const box = screen.getByDisplayValue('Untitled Workspace with a long name');
    fireEvent.change(box, { target: { value: 'Leads' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onRenameWorkspace).toHaveBeenCalledWith('ws-2', 'Leads');
  });

  it('closes the tab from the menu, and offers no Delete when deleting is not allowed', () => {
    updatePreferences.mockClear();
    header({});
    expect(screen.queryByRole('menuitem', { name: 'Delete workspace…' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Close tab' }));
    expect(updatePreferences.mock.calls[0][0].browser.dockedWorkspaceCardIds).toEqual(['ws-1']);
  });
});
