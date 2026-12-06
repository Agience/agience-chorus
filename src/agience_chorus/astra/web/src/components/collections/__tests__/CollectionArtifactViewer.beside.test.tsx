import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import CollectionArtifactViewer from '../CollectionArtifactViewer';
import type { Artifact } from '@/context/workspace/workspace.types';

const { members, addMock, listMock } = vi.hoisted(() => ({
  members: [] as unknown[], addMock: vi.fn(), listMock: vi.fn(),
}));

vi.mock('@/api/collections', () => ({
  changeMemberships: vi.fn(),
  listCollectionArtifacts: (...a: unknown[]) => listMock(...a),
  subscribeCollectionEvents: () => () => {},
}));
vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({ artifacts: [], deleteArtifact: vi.fn(), patchArtifactLocally: vi.fn() }),
}));
vi.mock('@/context/dialog/useConfirm', () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock('@/api/workspaces', () => ({ addArtifactToWorkspace: (...a: unknown[]) => addMock(...a) }));
vi.mock('@/components/browser/CardTypePickerDialog', () => ({
  default: ({ open, onSelect }: { open: boolean; onSelect: (t: string) => void }) =>
    open ? <button onClick={() => onSelect('text/markdown')}>Markdown</button> : null,
}));
vi.mock('@/components/common/CardGrid', () => ({ default: () => null }));
vi.mock('@/components/common/CardList', () => ({ default: () => null }));

const collection = { id: 'col-1', context: '{}', content: '', state: 'live', allowed_actions: ['read', 'create'] } as Artifact;

// Crystal names a new member on a delegation that opens no title, so it numbers against the
// titles the viewer sends; the viewer sends the ones it shows.
describe('CollectionArtifactViewer new artifact', () => {
  beforeEach(() => {
    members.length = 0;
    listMock.mockReset().mockImplementation(async () => members.map((m) => ({ ...(m as object) })));
    addMock.mockReset().mockImplementation(async (containerId: string) => {
      const created = { id: `n${members.length + 1}`, root_id: `n${members.length + 1}`, state: 'live',
        content: '', context: JSON.stringify({ title: 'Untitled Markdown' }), collection_id: containerId };
      members.push(created);
      return created;
    });
  });

  it('sends the titles it shows beside the new one', async () => {
    render(<CollectionArtifactViewer artifact={collection} />);
    for (let i = 0; i < 2; i++) {
      const listed = listMock.mock.calls.length;
      fireEvent.click(await screen.findByTitle(/^New artifact in this/));
      fireEvent.click(await screen.findByText('Markdown'));
      await waitFor(() => expect(addMock).toHaveBeenCalledTimes(i + 1));
      await waitFor(() => expect(listMock.mock.calls.length).toBeGreaterThan(listed));
    }
    const beside = addMock.mock.calls.map((c) => (c[1] as { beside?: string[] }).beside);
    expect(beside).toEqual([[], ['Untitled Markdown']]);
  });
});
