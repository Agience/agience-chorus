import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// An invite made for the person and still waiting, as the Inbox's `invites` operation lists it, is in
// Needs you with Accept and Decline in place; its record in the feed is not news under For you.
const INVITE = 'application/vnd.agience.grant-invite+json';
const { actOnInvite, offeredInvites, sendAddressLink, waitForAccess, me } = vi.hoisted(() => ({
  actOnInvite: vi.fn(), offeredInvites: vi.fn(), sendAddressLink: vi.fn(), waitForAccess: vi.fn(),
  me: { user: { id: 'p-1', email: 'pat@example.invalid', email_verified: true } },
}));
vi.mock('../../api/feed', async (real) => ({
  ...(await real<typeof import('../../api/feed')>()),
  readFeed: async () => ({
    items: [
      { id: 'inv-a', content_type: INVITE, context: { title: 'Invite: Party' }, why: 'their-inbox' },
      { id: 'w1', content_type: 'text/plain', context: { title: 'Weekly order' }, why: 'k' },
    ],
    next: null,
  }),
}));
vi.mock('../../api/invites', async (real) => ({
  ...(await real<typeof import('../../api/invites')>()),
  offeredInvites: () => offeredInvites(),
  actOnInvite: (...a: unknown[]) => actOnInvite(...a),
  sendAddressLink: (...a: unknown[]) => sendAddressLink(...a),
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => me }));
vi.mock('../../components/browser/invites', () => ({ waitForAccess: (id: string) => waitForAccess(id) }));

import InboxTab from '../InboxTab';

const PARTY = { id: 'inv-a', invite_id: 'g-1', resource_id: 'party', resource_name: 'Party', actions: ['read'], from: 'Ann' };

describe('the phone Inbox invites', () => {
  it('lists a waiting invite under Needs you, and Accept takes it in place', async () => {
    offeredInvites.mockResolvedValue([PARTY]);
    actOnInvite.mockResolvedValue({});
    render(<InboxTab onOpen={vi.fn()} />);
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    await waitFor(() => expect(needs).toHaveTextContent('Party'));
    expect(needs).toHaveTextContent('Ann invites you');
    expect(screen.getByRole('region', { name: 'For you' })).not.toHaveTextContent('Invite: Party');
    offeredInvites.mockResolvedValue([]);
    fireEvent.click(within(needs).getByRole('button', { name: 'Accept Party' }));
    await waitFor(() => expect(actOnInvite).toHaveBeenCalledWith('inv-a', 'accept'));
    expect(await screen.findByText('Joined Party.')).toBeTruthy();
  });

  it('Accept opens what was joined once the store lets the person read it', async () => {
    offeredInvites.mockResolvedValue([PARTY]);
    actOnInvite.mockResolvedValue({});
    const party = { id: 'party', content_type: 'text/markdown', context: { title: 'Party' } };
    waitForAccess.mockResolvedValue(party);
    const onOpen = vi.fn();
    render(<InboxTab onOpen={onOpen} />);
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    await waitFor(() => expect(needs).toHaveTextContent('Party'));
    fireEvent.click(within(needs).getByRole('button', { name: 'Accept Party' }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith(party));
    expect(waitForAccess).toHaveBeenCalledWith('party');
  });

  it('an Accept the store has not caught up with opens nothing and says it joined', async () => {
    offeredInvites.mockResolvedValue([PARTY]);
    actOnInvite.mockResolvedValue({});
    waitForAccess.mockResolvedValue(null);
    const onOpen = vi.fn();
    render(<InboxTab onOpen={onOpen} />);
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    await waitFor(() => expect(needs).toHaveTextContent('Party'));
    fireEvent.click(within(needs).getByRole('button', { name: 'Accept Party' }));
    expect(await screen.findByText('Joined Party.')).toBeTruthy();
    await waitFor(() => expect(waitForAccess).toHaveBeenCalled());
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('Decline answers the invite with its decline', async () => {
    offeredInvites.mockResolvedValue([PARTY]);
    actOnInvite.mockResolvedValue({});
    render(<InboxTab onOpen={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Decline Party' }));
    await waitFor(() => expect(actOnInvite).toHaveBeenCalledWith('inv-a', 'decline'));
  });

  it('offers a person whose address is not confirmed the link, since invites to it wait on that', async () => {
    offeredInvites.mockResolvedValue([]);
    sendAddressLink.mockResolvedValue(undefined);
    me.user.email_verified = false;
    render(<InboxTab onOpen={vi.fn()} />);
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    expect(needs).toHaveTextContent('Confirm your address to see invites sent to it.');
    fireEvent.click(within(needs).getByRole('button', { name: 'Send the link' }));
    await waitFor(() => expect(sendAddressLink).toHaveBeenCalledWith('pat@example.invalid'));
    expect(await screen.findByText(/on its way to pat@example.invalid/)).toBeTruthy();
    me.user.email_verified = true;
  });
});
