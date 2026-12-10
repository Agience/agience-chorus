import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import FloatingCardWindow from '../FloatingCardWindow';

const viewerSpy = vi.fn(({ state }: { state?: string }) => <div data-testid="generic-viewer">state-{state ?? 'view'}</div>);

vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({
    openedArtifacts: [],
    keepOpenedArtifact: () => {},
    // As the provider decides it: Mantle allows the caller update, and it is not archived.
    isEditable: (a?: { state?: string; allowed_actions?: string[] } | null) =>
      Boolean(a) && a?.state !== 'archived' && Boolean(a?.allowed_actions?.includes('update')),
    artifacts: [
      {
        id: 'mine',
        context: JSON.stringify({ title: 'Mine', content_type: 'text/plain' }),
        content: 'hello',
        state: 'live',
        collection_ids: [],
        allowed_actions: ['read', 'update'],
      },
      {
        id: 'shared',
        context: JSON.stringify({ title: 'Shared with a Viewer', content_type: 'text/plain' }),
        content: 'hello',
        state: 'live',
        collection_ids: [],
        allowed_actions: ['read'],
      },
    ],
    displayedArtifacts: [],
    updateArtifact: vi.fn(),
    readVersion: async () => ({ etag: '' }),
  }),
}));

vi.mock('@/hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({
    activeWorkspaceId: 'ws-1',
    updateWorkspace: vi.fn(),
  }),
}));

vi.mock('@/hooks/useCollections', () => ({
  useCollections: () => ({
    collections: [],
  }),
}));

vi.mock('@/registry/content-types', () => ({
  getContentType: () => ({
    id: 'text',
    defaultMode: 'floating',
    defaultState: 'view',
    states: ['view', 'edit'],
    viewer: async () => ({ default: viewerSpy }),
  }),
}));

vi.mock('@/registry/viewer-map', () => ({
  defaultFactory: async () => ({ default: () => <div data-testid="generic-viewer">generic-viewer</div> }),
}));

vi.mock('@/components/ui/icon-button', () => ({
  IconButton: ({ children, active: _active, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) => (
    <button type="button" {...props}>{children}</button>
  ),
}));

vi.mock('@/components/common/CollectionChip', () => ({
  CollectionChip: () => <div />,
}));

vi.mock('@/components/modals/CollectionPicker', () => ({
  CollectionPicker: () => null,
}));

vi.mock('@/components/containers/ContainerCardViewer', () => ({
  default: () => <div data-testid="container-viewer">container-viewer</div>,
}));

vi.mock('@/hooks/useDebouncedSave', () => ({
  useDebouncedSave: () => ({
    isSaving: false,
    lastSaved: null,
    resetTracking: () => {},
  }),
}));

vi.mock('@/api/collections', () => ({
}));

describe('FloatingCardWindow Edit', () => {
  // BUG-120/076 (B-7464): a Viewer of a shared collection was offered Edit, which the server refuses.
  it('offers Edit only when the caller may change the artifact', async () => {
    const { unmount } = render(<FloatingCardWindow artifactId="mine" zIndex={10} onClose={() => {}} />);
    expect(await screen.findByTitle('Edit')).toBeInTheDocument();
    unmount();
    render(<FloatingCardWindow artifactId="shared" zIndex={10} onClose={() => {}} />);
    await screen.findByTestId('generic-viewer');
    expect(screen.queryByTitle('Edit')).toBeNull();
  });
});
