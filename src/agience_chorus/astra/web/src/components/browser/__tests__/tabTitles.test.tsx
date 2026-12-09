// A workspace tab reads its name alone, the same at desktop and phone width. Only workspaces that
// share a name carry the day or the minute each was made, and never seconds.
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';

import BrowserHeader from '../BrowserHeader';

const WORKSPACES = [
  { id: 'ws-1', name: 'UX pass 202612042200', created_time: '2026-12-04T22:00:00' },
  { id: 'ws-2', name: 'Untitled Workspace', created_time: '2026-11-11T11:35:07', label_at: 'minute' },
  { id: 'ws-3', name: 'Untitled Workspace', created_time: '2026-11-11T11:36:41', label_at: 'second' },
];
vi.mock('../../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ createArtifact: vi.fn() }) }));
vi.mock('../../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: WORKSPACES, activeWorkspace: WORKSPACES[0],
                          setActiveWorkspaceId: vi.fn(), openWorkspaceTab: vi.fn() }),
}));
vi.mock('../../../hooks/usePreferences', () => ({
  usePreferences: () => ({ preferences: {}, updatePreferences: vi.fn(), isLoading: false }),
}));
vi.mock('../../../api/collections', () => ({ listCollections: vi.fn().mockResolvedValue([]) }));

function tabTitles(width: number): string[] {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  const view = render(
    <BrowserHeader activeSource={null} onToggleFilters={() => {}} filtersOpen={false} hasActiveFilter={false}
                   activeFilter="all" viewMode="grid" onViewModeChange={() => {}} />,
  );
  act(() => { window.dispatchEvent(new Event('resize')); });
  const titles = screen.getAllByRole('tab').map(t => t.textContent ?? '');
  view.unmount();
  return titles;
}

describe('workspace tab titles', () => {
  it('a named workspace reads its name alone, the same at desktop and at 390', () => {
    const desktop = tabTitles(1440);
    expect(desktop[0]).toBe('UX pass 202612042200');
    expect(tabTitles(390)).toEqual(desktop);
  });

  it('two untitled workspaces differ by when they were made, with no seconds', () => {
    const [, a, b] = tabTitles(1440);
    expect(a).not.toBe(b);
    for (const title of [a, b]) expect(title).toMatch(/^Untitled Workspace · 11 Nov( 2026)? \d{2}:\d{2}$/);
  });
});
