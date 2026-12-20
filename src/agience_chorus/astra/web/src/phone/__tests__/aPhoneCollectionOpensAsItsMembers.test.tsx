import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const COLLECTION = 'application/vnd.agience.collection+json';
const children = vi.fn();
vi.mock('../../api/collections', () => ({ listCollectionArtifacts: (id: string) => children(id) }));
vi.mock('../ArtifactActions', () => ({ default: () => null }));
vi.mock('../../registry/content-types', () => ({
  getContentType: (a: { content_type?: string }) => ({
    content_type: a.content_type, label: a.content_type === COLLECTION ? 'Collection' : 'Note', color: '#888',
    isContainer: a.content_type === COLLECTION,
    viewer: async () => ({ default: () => <p>viewer of a body</p> }),
  }),
}));

import ArtifactView from '../ArtifactView';

// A collection on the phone opens as what is in it, each member opening in turn; it is never read as
// a body, which a collection has none of.
describe('a collection opened on the phone', () => {
  it('lists its members, and a tap opens one', async () => {
    children.mockResolvedValue([{ id: 'n1', content_type: 'text/plain', context: { title: 'Weekly order' } }]);
    const onOpen = vi.fn();
    render(<ArtifactView artifact={{ id: 'k', content_type: COLLECTION, context: { title: 'Probe sources' } } as never}
                         place="Inbox" onBack={vi.fn()} onOpen={onOpen} />);
    fireEvent.click(await screen.findByRole('button', { name: /Weekly order/ }));
    expect(children).toHaveBeenCalledWith('k');
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }));
    expect(screen.queryByText('viewer of a body')).toBeNull();
  });

  it('says so when it is empty, and when what is in it cannot be read', async () => {
    children.mockResolvedValueOnce([]);
    const { unmount } = render(<ArtifactView artifact={{ id: 'k', content_type: COLLECTION, context: {} } as never}
                                             place="Inbox" onBack={vi.fn()} onOpen={vi.fn()} />);
    expect(await screen.findByText('Nothing is in here yet.')).toBeTruthy();
    unmount();
    children.mockRejectedValueOnce(new Error('403'));
    render(<ArtifactView artifact={{ id: 'k', content_type: COLLECTION, context: {} } as never}
                         place="Inbox" onBack={vi.fn()} onOpen={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/cannot be read now/);
  });
});
