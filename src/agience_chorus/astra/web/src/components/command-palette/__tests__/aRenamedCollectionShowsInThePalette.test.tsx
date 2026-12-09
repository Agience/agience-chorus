/**
 * The command palette lists the collections the collections provider holds, so a collection
 * renamed anywhere in the app shows under its new name the next time Ctrl+K opens.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';

import { CollectionsProvider } from '@/context/collections/CollectionsProvider';
import { announceArtifactChange } from '@/constants/strings';
import { COLLECTION_CONTENT_TYPE } from '@/utils/content-type';
import CommandPalette from '../CommandPalette';

const listCollectionsMock = vi.fn();
vi.mock('@/api/collections', () => ({
  listCollections: (...args: unknown[]) => listCollectionsMock(...args),
  createCollection: vi.fn(),
}));
vi.mock('@/api/recents', () => ({
  listRecents: vi.fn().mockResolvedValue([]),
  visitRecent: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ isAuthenticated: true, loading: false }),
}));
vi.mock('@/hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: [], openWorkspaceTab: vi.fn() }),
}));
vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({ selectedArtifactIds: [], extractInformationFromSelection: vi.fn() }),
}));
vi.mock('@/components/common/CollectionPlace', () => ({ default: () => null }));

let toggle: ((event: { preventDefault: () => void }) => void) | undefined;
vi.mock('@/context/shortcuts/useShortcuts', () => ({
  useShortcuts: () => ({
    registerShortcut: (s: { handler: typeof toggle }) => { toggle = s.handler; return () => {}; },
  }),
}));

const row = (name: string) => ({
  id: 'c-1', name, description: '', created_by: 'p', created_time: '', modified_time: '',
  content_type: COLLECTION_CONTENT_TYPE,
});

describe('the command palette', () => {
  beforeEach(() => {
    listCollectionsMock.mockReset();
    toggle = undefined;
    // jsdom has no ResizeObserver or scrollIntoView, and the palette's list (cmdk) uses both.
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('shows a collection under its new name after it is renamed', async () => {
    listCollectionsMock.mockResolvedValueOnce([row('Old name')]).mockResolvedValue([row('New name')]);
    render(<CollectionsProvider><CommandPalette /></CollectionsProvider>);

    await act(async () => { toggle?.({ preventDefault: () => {} }); });
    expect(await screen.findByText('Old name')).toBeTruthy();
    await act(async () => { toggle?.({ preventDefault: () => {} }); });

    await act(async () => { announceArtifactChange({ id: 'c-1', content_type: COLLECTION_CONTENT_TYPE }); });
    await act(async () => { toggle?.({ preventDefault: () => {} }); });

    expect(await screen.findByText('New name')).toBeTruthy();
    expect(screen.queryByText('Old name')).toBeNull();
  });
});
