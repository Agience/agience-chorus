import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import CollectionArtifactViewer from '../CollectionArtifactViewer';
import type { Artifact } from '@/context/workspace/workspace.types';

// New artifact > Markdown in a collection window makes the artifact in that collection and opens it
// in edit mode, where its title field is shown; a second one opens its own window the same way.

const { listMock, createMock } = vi.hoisted(() => ({
  listMock: vi.fn(),
  createMock: vi.fn(),
}));

vi.mock('@/api/collections', () => ({
  listCollectionArtifacts: (...args: unknown[]) => listMock(...args),
  changeMemberships: vi.fn(),
  subscribeCollectionEvents: () => () => {},
}));

vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({ artifacts: [], deleteArtifact: vi.fn(), patchArtifactLocally: vi.fn() }),
}));

vi.mock('@/context/dialog/useConfirm', () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock('@/api/workspaces', () => ({ addArtifactToWorkspace: vi.fn() }));
vi.mock('@/components/common/CardGrid', () => ({ default: () => null }));
vi.mock('@/components/common/CardList', () => ({ default: () => null }));

vi.mock('@/utils/createSettingUp', () => ({
  createSettingUp: (...args: unknown[]) => createMock(...args),
}));

vi.mock('@/registry/content-types', () => ({
  getContentTypeById: (id: string) => (id === 'text/markdown'
    ? { content_type: 'text/markdown', states: ['view', 'edit'] }
    : undefined),
}));

// The type picker, as the browser's: one choice per type, each calling onSelect with its type.
vi.mock('@/components/browser/CardTypePickerDialog', () => ({
  default: ({ open, onSelect }: { open: boolean; onSelect: (t: string) => void }) => (open
    ? <button onClick={() => onSelect('text/markdown')}>Markdown</button>
    : null),
}));

const collection = {
  id: 'col-1', context: '{}', content: '', state: 'live', allowed_actions: ['read', 'create'],
} as Artifact;

describe('CollectionArtifactViewer New artifact', () => {
  beforeEach(() => {
    listMock.mockReset().mockResolvedValue([]);
    createMock.mockReset();
  });

  it('makes a Markdown artifact in this collection and opens each new one to edit its title', async () => {
    const opened = vi.fn();
    createMock
      .mockResolvedValueOnce({ id: 'a1', content_type: 'text/markdown', context: '{}', content: '' })
      .mockResolvedValueOnce({ id: 'a2', content_type: 'text/markdown', context: '{}', content: '' });
    render(<CollectionArtifactViewer artifact={collection} onOpenArtifact={opened} />);

    for (const id of ['a1', 'a2']) {
      fireEvent.click(await screen.findByTitle(/^New artifact in this/));
      fireEvent.click(await screen.findByText('Markdown'));
      await waitFor(() => expect(opened).toHaveBeenLastCalledWith(
        expect.objectContaining({ id }), { startInEditMode: true }));
    }
    expect(createMock).toHaveBeenCalledTimes(2);
    for (const call of createMock.mock.calls) {
      expect(call[0]).toBe('col-1');
      expect(call[1]).toMatchObject({ content_type: 'text/markdown' });
    }
  });
});
