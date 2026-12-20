import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// A notice is what a workflow rule told the person: an artifact that entered a state they are told of.
// The Inbox lists each below the requests, by its title and state, and a tap opens the artifact.
const NOTICE = 'application/vnd.agience.notice+json';
const { getArtifact, post, get } = vi.hoisted(() => ({ getArtifact: vi.fn(), post: vi.fn(), get: vi.fn() }));
// The Inbox is one read of the feed (`/artifacts/visible?order=changed`): the notice, a note in the
// Kitchen collection the person reads, that collection, and a slip naming someone else.
const FEED = [
  { id: 'n1', content_type: NOTICE, context: { title: 'Snow pants', about: 'req-1', state: 'accepted' }, why: 'inbox',
    needs: 'in your Inbox' },
  { id: 'w1', content_type: 'text/plain', context: { title: 'Weekly order' }, why: 'k' },
  { id: 'k', content_type: 'application/vnd.agience.collection+json', context: { title: 'Kitchen' }, why: 'k' },
  { id: 's9', content_type: 'application/vnd.agience.permission-slip+json', context: {},
    content: JSON.stringify({ grantor: 'someone-else', actions: ['read'] }), why: 'k' },
];
let feed: object[] = FEED;
get.mockImplementation(async (url: string, config?: { params?: { order?: string } }) => ({
  items: url === '/artifacts/visible' && config?.params?.order === 'changed' ? feed : [],
}));
vi.mock('../../api/api', () => ({ post, get }));
vi.mock('../../api/artifacts', () => ({ getArtifact, createArtifact: vi.fn(), readArtifactVersion: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'p-1' } }) }));

import InboxTab from '../InboxTab';

describe('the phone Inbox notices', () => {
  it('lists a notice by its title and state, and a tap opens its artifact', async () => {
    getArtifact.mockResolvedValue({ id: 'req-1', context: '{}' });
    const onOpen = vi.fn();
    render(<InboxTab onOpen={onOpen} />);
    const item = await screen.findByRole('button', { name: /^Snow pants/ });
    expect(item).toHaveTextContent('Now accepted');
    fireEvent.click(item);
    await waitFor(() => expect(getArtifact).toHaveBeenCalledWith('req-1'));
    expect(onOpen).toHaveBeenCalledWith({ id: 'req-1', context: '{}' });
  });

  it('puts any other row the node marks as waiting on the person under Needs you, with its reason', async () => {
    feed = [...FEED, { id: 't1', content_type: 'application/vnd.agience.work-item+json',
                       context: { title: 'Fix the boiler' }, why: 'k', needs: 'assigned to you' }];
    const onOpen = vi.fn();
    render(<InboxTab onOpen={onOpen} />);
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    const item = within(needs).getByRole('button', { name: /^Fix the boiler/ });
    expect(item).toHaveTextContent('assigned to you');
    expect(screen.getByRole('region', { name: 'For you' })).not.toHaveTextContent('Fix the boiler');
    fireEvent.click(item);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }));
    feed = FEED;
  });

  it('puts the notice under Needs you and the rest under For you, each saying why', async () => {
    const onOpen = vi.fn();
    render(<InboxTab onOpen={onOpen} />);
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    expect(needs).toHaveTextContent('Snow pants');
    const forYou = screen.getByRole('region', { name: 'For you' });
    const order = within(forYou).getByRole('button', { name: /^Weekly order/ });
    expect(order).toHaveTextContent('New in Kitchen');
    expect(forYou).not.toHaveTextContent('Snow pants');
    expect(screen.queryByRole('article')).toBeNull();
    fireEvent.click(order);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'w1' }));
    // Acted on in place: its own actions, as on its screen, without opening it.
    fireEvent.click(within(forYou).getByRole('button', { name: 'More for Weekly order' }));
    expect(await screen.findByRole('dialog', { name: 'More for Weekly order' })).toBeTruthy();
    expect(within(forYou).getByRole('button', { name: 'Share Weekly order' })).toBeTruthy();
  });

  it('makes ten changes under one collection one item with a count of ten, opened to the collection', async () => {
    const more = Array.from({ length: 9 }, (_, i) => ({ id: `w${i + 2}`, content_type: 'text/plain',
                                                      context: { title: `List ${i + 2}` }, why: 'k' }));
    feed = [...FEED, ...more];
    const onOpen = vi.fn();
    render(<InboxTab onOpen={onOpen} />);
    const forYou = await screen.findByRole('region', { name: 'For you' });
    const kitchen = within(forYou).getByRole('button', { name: /^Kitchen/ });
    expect(kitchen).toHaveTextContent('10 changes');
    expect(within(forYou).queryByText('Weekly order')).toBeNull();
    // Acted on like any row: the collection's own actions, Share among them.
    expect(within(forYou).getByRole('button', { name: 'Share Kitchen' })).toBeTruthy();
    fireEvent.click(kitchen);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'k' }));
    feed = FEED;
  });

  it('says a collection alone changed, never whose it is', async () => {
    feed = [{ id: 'mine', content_type: 'application/vnd.agience.collection+json', context: { title: 'Desk' }, why: 'mine' }];
    render(<InboxTab onOpen={vi.fn()} />);
    const forYou = await screen.findByRole('region', { name: 'For you' });
    expect(within(forYou).getByRole('button', { name: /^Desk/ })).toHaveTextContent('Updated');
    expect(forYou).not.toHaveTextContent('Shared with you');
    feed = FEED;
  });

  it('marks a notice done, and snoozes one until the next morning', async () => {
    post.mockResolvedValue({});
    render(<InboxTab onOpen={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Done: Snow pants' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/artifacts/n1/op/done', {}));
    fireEvent.click(screen.getByRole('button', { name: 'Snooze Snow pants' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/artifacts/n1/op/snooze',
      { until: expect.stringMatching(/T09:00:00[+-]\d\d:\d\d$/) }));
  });

  it('says plainly what did not happen when a notice cannot be marked done, never a status code', async () => {
    post.mockRejectedValue(new Error('Request failed with status code 403'));
    render(<InboxTab onOpen={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Done: Snow pants' }));
    expect(await screen.findByText('Not marked done: Snow pants. Try again.')).toBeTruthy();
    expect(screen.queryByText(/status code/)).toBeNull();
  });
});
