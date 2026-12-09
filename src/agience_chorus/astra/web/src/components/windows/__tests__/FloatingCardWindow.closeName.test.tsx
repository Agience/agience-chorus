// With several artifact windows open, each close button says which artifact it closes.
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import FloatingCardWindow from '../FloatingCardWindow';

vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({
    openedArtifacts: [], keepOpenedArtifact: () => {},
    isEditable: () => true, patchArtifactLocally: vi.fn(),
    artifacts: [
      { id: 'a', root_id: 'a', state: 'live', content: '',
        context: JSON.stringify({ title: 'Plans', content_type: 'text/markdown' }) },
      { id: 'b', root_id: 'b', state: 'live', content: '',
        context: JSON.stringify({ title: 'Budget', content_type: 'text/markdown' }) },
    ],
    displayedArtifacts: [], updateArtifact: vi.fn(), readVersion: async () => ({ etag: '' }),
  }),
}));
vi.mock('@/hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ activeWorkspaceId: 'ws', updateWorkspace: vi.fn(), workspaces: [] }),
}));
vi.mock('@/registry/content-types', () => ({
  getContentType: () => ({ id: 'text', defaultMode: 'floating', defaultState: 'view', states: ['view'],
                           viewer: async () => ({ default: () => <div /> }) }),
}));
vi.mock('@/registry/viewer-map', () => ({ defaultFactory: async () => ({ default: () => <div /> }) }));
vi.mock('@/components/ui/icon-button', () => ({
  IconButton: ({ children, active: _a, label, ...props }:
    React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; label: string }) => (
    <button type="button" aria-label={label} {...props}>{children}</button>),
}));
vi.mock('@/components/containers/ContainerCardViewer', () => ({ default: () => <div /> }));
vi.mock('@/hooks/useDebouncedSave', () => ({
  useDebouncedSave: () => ({ isSaving: false, lastSaved: null, resetTracking: () => {} }),
}));
vi.mock('@/api/collections', () => ({ changeMemberships: vi.fn(),
                                       getCollection: vi.fn().mockResolvedValue({ name: 'x' }) }));

describe('an artifact window close button', () => {
  it('is named Close and the artifact title, one per window', () => {
    render(<>
      <FloatingCardWindow artifactId="a" zIndex={1} onClose={() => {}} />
      <FloatingCardWindow artifactId="b" zIndex={2} onClose={() => {}} />
    </>);

    expect(screen.getByRole('button', { name: 'Close Plans' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close Budget' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });
});
