import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// More on the phone offers the desktop menu's Assign to collections, under that one name. It opens the
// desktop's collection picker on the collections the artifact is in, and changes only those the
// person changed.
const { assignCollections } = vi.hoisted(() => ({ assignCollections: vi.fn(async () => true) }));
vi.mock('@/components/common/assignCollections', () => ({ assignCollections }));
vi.mock('@/api/drops', () => ({ operatorsOf: vi.fn(async () => []), dropOn: vi.fn() }));
vi.mock('@/components/modals/CollectionPicker', () => ({
  CollectionPicker: ({ title, selectedCollectionIds, onSelect }: {
    title: string; selectedCollectionIds: string[]; onSelect: (ids: string[]) => void;
  }) => (
    <div role="dialog" aria-label={title}>
      <p>ticked: {selectedCollectionIds.join(',')}</p>
      <button type="button" onClick={() => onSelect(['c-kept', 'c-new'])}>Assign</button>
    </div>
  ),
}));

import type { Artifact } from '@/context/workspace/workspace.types';
import ArtifactActions from '../ArtifactActions';

describe('a phone artifact assigns to collections from More', () => {
  it('offers Assign to collections and changes the collections picked', async () => {
    const note = { id: 'a1', state: 'live', content: '', allowed_actions: ['read', 'update'],
                   context: JSON.stringify({ title: 'Plans' }), container_ids: ['ws-1', 'c-kept'] } as unknown as Artifact;
    render(<ArtifactActions artifact={note} onSaid={() => {}} onGone={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('button', { name: 'Assign to collections…' }));

    const picker = screen.getByRole('dialog', { name: 'Assign 1 artifact to collections' });
    expect(picker.textContent).toContain('ticked: ws-1,c-kept');
    expect(screen.queryByRole('dialog', { name: 'More for Plans' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(assignCollections).toHaveBeenCalledWith('a1', ['ws-1', 'c-kept'], ['c-kept', 'c-new']));
  });
});
