// B-5669: the shared icon button always has a name, and a toggle announces whether it is on.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { IconButton } from '../icon-button';
import FloatingCardWindow from '../../windows/FloatingCardWindow';

vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({
    openedArtifacts: [], keepOpenedArtifact: () => {},
    isEditable: () => true, patchArtifactLocally: vi.fn(),
    artifacts: [{
      id: 'backlog', root_id: 'backlog', state: 'live', content: '',
      context: JSON.stringify({ title: 'Backlog', content_type: 'text/plain' }),
      committed_collection_ids: [], container_ids: ['ws-agency'],
      containers: [{ id: 'ws-agency', name: 'Agience' }],
    }],
    displayedArtifacts: [], updateArtifact: vi.fn(), readVersion: async () => ({ etag: '' }),
  }),
}));
vi.mock('@/hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ activeWorkspaceId: 'ws-agency', updateWorkspace: vi.fn(),
                          workspaces: [{ id: 'ws-agency', name: 'Agience' }] }),
}));
vi.mock('@/registry/content-types', () => ({
  getContentType: () => ({ id: 'text', defaultMode: 'floating', defaultState: 'view', states: ['view'],
                           viewer: async () => ({ default: () => <div /> }) }),
}));
vi.mock('@/registry/viewer-map', () => ({ defaultFactory: async () => ({ default: () => <div /> }) }));
vi.mock('@/components/common/CollectionChip', () => ({ CollectionChip: ({ name }: { name: string }) => <div>chip:{name}</div> }));
vi.mock('@/components/modals/CollectionPicker', () => ({ CollectionPicker: () => null }));
vi.mock('@/components/containers/ContainerCardViewer', () => ({ default: () => <div /> }));
vi.mock('@/hooks/useDebouncedSave', () => ({
  useDebouncedSave: () => ({ isSaving: false, lastSaved: null, resetTracking: () => {} }),
}));
vi.mock('@/api/collections', () => ({ changeMemberships: vi.fn(),
                                       getCollection: vi.fn().mockResolvedValue({ name: 'x' }) }));

describe('An icon button', () => {
  it('is named by its label', () => {
    render(<IconButton label="Open help">?</IconButton>);
    expect(screen.getByRole('button', { name: 'Open help' })).toBeTruthy();
  });

  it('keeps an explicit aria-label over its label', () => {
    render(<IconButton label="Help" aria-label="Open help">?</IconButton>);
    expect(screen.getByRole('button', { name: 'Open help' })).toBeTruthy();
  });

  it('announces a toggle as pressed or not pressed', () => {
    const { rerender } = render(<IconButton label="Collections" active={false}>c</IconButton>);
    expect(screen.getByRole('button', { name: 'Collections' }).getAttribute('aria-pressed')).toBe('false');
    rerender(<IconButton label="Collections" active>c</IconButton>);
    expect(screen.getByRole('button', { name: 'Collections' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('does not mark a plain button as a toggle', () => {
    render(<IconButton label="Close">x</IconButton>);
    expect(screen.getByRole('button', { name: 'Close' }).hasAttribute('aria-pressed')).toBe(false);
  });
});

describe('The card window Assign to collections button', () => {
  it('is announced as pressed while the Collections panel is open', async () => {
    render(<FloatingCardWindow artifactId="backlog" zIndex={10} onClose={() => {}} />);
    const button = await screen.findByRole('button', { name: 'Assign to collections' });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button);
    expect((await screen.findByRole('button', { name: 'Assign to collections' })).getAttribute('aria-pressed')).toBe('true');
  });
});
