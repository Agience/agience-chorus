import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const found = { id: 'n1', content_type: 'text/markdown', context: JSON.stringify({ title: 'Tasting notes' }),
                content: 'Squash soup', state: 'committed', modified_time: '2026-12-16T10:00:00Z' };

const searchGlobal = vi.fn();
vi.mock('../../hooks/useContainerView', () => ({ useContainerView: (_c: string, _ch: unknown, held: unknown[]) => ({ view: { artifacts: held }, reload: () => undefined }) }));
vi.mock('../../api/search', () => ({ searchGlobal: (r: unknown) => searchGlobal(r), searchWorkspace: vi.fn() }));
vi.mock('../ShareSheet', () => ({ default: ({ artifactId }: { artifactId: string }) => <p>share sheet for {artifactId}</p> }));
vi.mock('../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ artifacts: [] }) }));
vi.mock('../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: [], activeWorkspace: { id: 'k', name: 'Kitchen' },
                          activeWorkspaceId: 'k', setActiveWorkspaceId: () => undefined }),
}));
vi.mock('../../registry/viewer-map', () => ({
  defaultFactory: async () => ({ default: ({ artifact }: { artifact: { content: string } }) => <p>viewer: {artifact.content}</p> }),
}));
vi.mock('../../registry/content-types', () => {
  const note = { id: 'note', content_type: 'text/markdown', label: 'Note', color: '#1D4ED8' };
  return { getSearchableTypes: () => [note], getContentType: () => note };
});

import PhoneFacet from '../PhoneFacet';

// Search on the phone asks Mantle across everything the person can read; a result opens full screen,
// drawn by its type's viewer, with Back and Share.
describe('a phone search finds and opens an artifact', () => {
  it('asks Mantle, lists what it finds, and opens one full screen', async () => {
    searchGlobal.mockResolvedValue({ artifacts: [found] });
    render(<PhoneFacet />);
    fireEvent.click(screen.getByRole('button', { name: /^Search$/ }));
    const field = screen.getByRole('searchbox', { name: 'Search everything you can read' });
    fireEvent.change(field, { target: { value: 'soup' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(searchGlobal).toHaveBeenCalledWith({ query_text: 'soup' });

    fireEvent.click(await screen.findByRole('button', { name: 'Tasting notes' }));
    const view = screen.getByRole('dialog', { name: 'Tasting notes' });
    expect(view.textContent).toContain('Kitchen');
    await waitFor(() => expect(screen.getByText('viewer: Squash soup')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(screen.getByText('share sheet for n1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('dialog', { name: 'Tasting notes' })).toBeNull();
  });
});
