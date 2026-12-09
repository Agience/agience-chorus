// The narrow top bar: logo, a Search/Workspace switch, Share, Help and one More menu.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { name: 'A', email: 'a@example.invalid' }, logout: vi.fn() }),
}));
vi.mock('../../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ createArtifact: vi.fn() }) }));
let allowed = ['read', 'share'];
vi.mock('@/hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ activeWorkspaceId: 'ws-1', workspaces: [{ id: 'ws-1', name: 'Pilot', allowed_actions: allowed }] }),
}));
vi.mock('@/hooks/useUpgradePrompt', () => ({ useUpgradePrompt: () => {} }));
vi.mock('../../modals/SettingsModal', () => ({ default: () => null }));
vi.mock('../../modals/HelpDialog', () => ({ default: () => null }));
vi.mock('../../common/ShareDialog', () => ({ ShareDialog: () => null }));

import HeaderBar from '../MainHeader';

describe('MainHeader — narrow', () => {
  it('keeps Share and Help in the bar and switches panels', () => {
    const onChange = vi.fn();
    render(
      <MemoryRouter>
        <HeaderBar activeSource={null} narrowPanel="right" onNarrowPanelChange={onChange} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Open help' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Share workspace' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Workspace' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Search' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(onChange).toHaveBeenCalledWith('left');
    // The folded icons are not in the bar itself.
    expect(screen.queryByTitle('User Menu')).toBeNull();
    expect(screen.queryByTitle('Trash')).toBeNull();
  });

  it('offers a Viewer no Share workspace, narrow or wide (BUG-076)', () => {
    allowed = ['read'];
    try {
      const { unmount } = render(<MemoryRouter><HeaderBar activeSource={null} narrowPanel="right" onNarrowPanelChange={() => {}} /></MemoryRouter>);
      expect(screen.queryByRole('button', { name: 'Share workspace' })).toBeNull();
      unmount();
      render(<MemoryRouter><HeaderBar activeSource={null} /></MemoryRouter>);
      expect(screen.queryByRole('button', { name: 'Share workspace' })).toBeNull();
    } finally {
      allowed = ['read', 'share'];
    }
  });

  it('offers Workspace details in More, by the name the wide header gives it', async () => {
    render(<MemoryRouter><HeaderBar activeSource={null} narrowPanel="right" onNarrowPanelChange={() => {}} /></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: 'Workspace details' })).toBeTruthy();
  });

  it('links to the approvals page from the user menu, narrow and wide (B-6180)', async () => {
    const { unmount } = render(<MemoryRouter><HeaderBar activeSource={null} narrowPanel="right" onNarrowPanelChange={() => {}} /></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' });
    const narrow = await screen.findByRole('menuitem', { name: 'Approvals' });
    expect(narrow.getAttribute('href')).toMatch(/\/approvals$/);
    unmount();
    render(<MemoryRouter><HeaderBar activeSource={null} /></MemoryRouter>);
    fireEvent.keyDown(screen.getByTitle('User Menu'), { key: 'Enter' });
    const wide = await screen.findByRole('menuitem', { name: 'Approvals' });
    expect(wide.getAttribute('href')).toMatch(/\/approvals$/);
  });

  it('offers no Dark mode control, narrow or wide, while no dark theme exists (B-5861)', async () => {
    const { unmount } = render(<MemoryRouter><HeaderBar activeSource={null} narrowPanel="right" onNarrowPanelChange={() => {}} /></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: /Trash/ })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /dark mode/i })).toBeNull();
    unmount();
    render(<MemoryRouter><HeaderBar activeSource={null} /></MemoryRouter>);
    expect(screen.queryByRole('button', { name: /dark mode/i })).toBeNull();
  });

  it('wide layout has no panel switch', () => {
    render(<MemoryRouter><HeaderBar activeSource={null} /></MemoryRouter>);
    expect(screen.queryByRole('group', { name: 'Panel' })).toBeNull();
  });
});
