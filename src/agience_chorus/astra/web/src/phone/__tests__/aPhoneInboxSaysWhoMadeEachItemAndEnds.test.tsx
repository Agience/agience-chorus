import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// Who wrote it and how far the person trusts them, and an end (design/feed.md). The node ranks the
// page and says who made each row; the Inbox says it on each item, opens an agent's prompt, and once
// nothing new is left says the person is caught up.
const { getArtifact, get } = vi.hoisted(() => ({ getArtifact: vi.fn(), get: vi.fn() }));
const FEED = [
  { id: 'k', content_type: 'application/vnd.agience.collection+json', context: { title: 'Kitchen' }, why: 'k' },
  { id: 'sum', content_type: 'text/markdown', context: { title: 'The week' }, why: 'h',
    maker: { kind: 'agent', person: 'p-1', agent: 'a-1' }, distance: 0, prompt: 'ask' },
  { id: 'bob', content_type: 'text/plain', context: { title: 'Shopping list' }, why: 'k',
    maker: { kind: 'person', person: 'p-bob' }, distance: 1 },
  { id: 'carol', content_type: 'text/plain', context: { title: 'Cheap watches' }, why: 'c',
    maker: { kind: 'person', person: 'p-carol' }, distance: null },
];
let caughtUp = true;
get.mockImplementation(async (url: string, config?: { params?: { order?: string } }) => (
  url === '/artifacts/visible' && config?.params?.order === 'changed'
    ? { items: FEED, has_more: !caughtUp, next_cursor: caughtUp ? null : 'c1', caught_up: caughtUp }
    : { items: [] }));
vi.mock('../../api/api', () => ({ post: vi.fn(), get }));
vi.mock('../../api/artifacts', () => ({ getArtifact, createArtifact: vi.fn(), readArtifactVersion: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'p-1' } }) }));

import InboxTab from '../InboxTab';

describe('the phone Inbox says who made each item and ends', () => {
  it('names the maker of each item by how well the person knows them, in the order the node ranked', async () => {
    render(<InboxTab onOpen={vi.fn()} />);
    const forYou = await screen.findByRole('region', { name: 'For you' });
    expect(within(forYou).getByRole('button', { name: /^The week/ })).toHaveTextContent('By your agent');
    expect(within(forYou).getByRole('button', { name: /^Shopping list/ })).toHaveTextContent('By someone you know');
    expect(within(forYou).getByRole('button', { name: /^Cheap watches/ })).toHaveTextContent('By someone you do not know');
    const text = forYou.textContent ?? '';
    expect(text.indexOf('Shopping list')).toBeLessThan(text.indexOf('Cheap watches'));
  });

  it("opens an agent's output's prompt", async () => {
    getArtifact.mockResolvedValue({ id: 'ask', context: '{}' });
    const onOpen = vi.fn();
    render(<InboxTab onOpen={onOpen} />);
    fireEvent.click(await screen.findByRole('button', { name: 'The prompt for The week' }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith({ id: 'ask', context: '{}' }));
    expect(screen.queryByRole('button', { name: 'The prompt for Shopping list' })).toBeNull();
  });

  it("says the person is caught up only once nothing new is left", async () => {
    caughtUp = false;
    const { unmount } = render(<InboxTab onOpen={vi.fn()} />);
    await screen.findByRole('region', { name: 'For you' });
    expect(screen.queryByText(/caught up/)).toBeNull();
    unmount();
    caughtUp = true;
    render(<InboxTab onOpen={vi.fn()} />);
    expect(await screen.findByText(/You're caught up/)).toBeTruthy();
  });
});
