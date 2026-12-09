// B-5841: in an artifact's Context panel each tag's remove control is named for its tag, and the
// Title, Description and Tags fields are named by their labels.
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import FloatingCardWindow from '../FloatingCardWindow';

vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({
    openedArtifacts: [], keepOpenedArtifact: () => {},
    isEditable: () => true, patchArtifactLocally: vi.fn(),
    artifacts: [{
      id: 'note', root_id: 'note', state: 'live', content: '',
      context: JSON.stringify({ title: 'Field notes', description: 'Notes', content_type: 'text/plain',
                                tags: ['alpha', 'beta'] }),
    }],
    displayedArtifacts: [], updateArtifact: vi.fn(), readVersion: async () => ({ etag: '' }),
  }),
}));
vi.mock('@/hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ activeWorkspaceId: 'ws-1', updateWorkspace: vi.fn(), workspaces: [] }),
}));
vi.mock('@/registry/content-types', () => ({
  getContentType: () => ({ id: 'text', defaultMode: 'floating', defaultState: 'view', states: ['view'],
                           viewer: async () => ({ default: () => <div /> }) }),
}));
vi.mock('@/registry/viewer-map', () => ({ defaultFactory: async () => ({ default: () => <div /> }) }));
vi.mock('@/components/ui/icon-button', () => ({
  IconButton: ({ children, active: _a, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) => (
    <button type="button" {...props}>{children}</button>),
}));
// The Context panel's collection chips and picker read collections over the network; stubbed here.
vi.mock('@/hooks/useCollections', () => ({ useCollections: () => ({ collections: [] }) }));
vi.mock('@/components/common/CollectionChip', () => ({ CollectionChip: () => <div /> }));
vi.mock('@/components/modals/CollectionPicker', () => ({ CollectionPicker: () => null }));
vi.mock('@/components/containers/ContainerCardViewer', () => ({ default: () => <div /> }));
// One resetTracking for every render, as the hook gives: the Context panel's sync effect depends on it,
// so a new function each render would run that effect, and its state updates, without end.
vi.mock('@/hooks/useDebouncedSave', () => {
  const resetTracking = () => {};
  return { useDebouncedSave: () => ({ isSaving: false, lastSaved: null, resetTracking }) };
});
vi.mock('@/api/collections', () => ({ getCollection: vi.fn().mockResolvedValue({ name: 'x' }) }));

describe('the Context panel names its controls', () => {
  it('names each tag\'s remove control for its tag, and each field by its label', async () => {
    render(<FloatingCardWindow artifactId="note" zIndex={10} onClose={() => {}} />);
    fireEvent.click(await screen.findByTitle('Context'));
    expect(await screen.findByRole('button', { name: 'Remove tag alpha' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove tag beta' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'x' })).toBeNull();
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Field notes');
    expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('Notes');
    expect(screen.getByLabelText('Tags').getAttribute('placeholder')).toBe('Add tag...');
  });
});
