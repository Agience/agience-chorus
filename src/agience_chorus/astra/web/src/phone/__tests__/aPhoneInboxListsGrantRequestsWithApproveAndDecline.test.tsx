import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// A grant request waiting on the person (Mantle lists only those they may answer) is in Needs you,
// with Approve and Decline in place, one tap each.
const { waitingGrantRequests, answerGrantRequest } = vi.hoisted(() => ({
  waitingGrantRequests: vi.fn(), answerGrantRequest: vi.fn(),
}));
vi.mock('../../api/feed', async (real) => ({
  ...(await real<typeof import('../../api/feed')>()),
  readFeed: async () => ({ items: [], next: null, caughtUp: true }),
}));
vi.mock('../../api/invites', async (real) => ({
  ...(await real<typeof import('../../api/invites')>()),
  offeredInvites: async () => [],
}));
vi.mock('../../api/grantRequests', () => ({
  waitingGrantRequests: () => waitingGrantRequests(),
  answerGrantRequest: (...a: unknown[]) => answerGrantRequest(...a),
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin-1' } }) }));

import InboxTab from '../InboxTab';

const ASK = { id: 'r-1', resource_id: 'S', name: 'Mail secret', notes: 'Read on this credential.',
              entry: { actions: ['read'] } };

describe('the phone Inbox grant requests', () => {
  it('lists a waiting grant request under Needs you, and Approve answers it in one tap', async () => {
    waitingGrantRequests.mockResolvedValue([ASK]);
    answerGrantRequest.mockResolvedValue({});
    render(<InboxTab onOpen={vi.fn()} />);
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    await waitFor(() => expect(needs).toHaveTextContent('Mail secret'));
    expect(needs).toHaveTextContent('Asks for read');
    waitingGrantRequests.mockResolvedValue([]);
    fireEvent.click(within(needs).getByRole('button', { name: 'Approve Mail secret' }));
    await waitFor(() => expect(answerGrantRequest).toHaveBeenCalledWith(ASK, 'approve'));
    expect(await screen.findByText('Approved: Mail secret.')).toBeTruthy();
  });

  it('Decline refuses it', async () => {
    waitingGrantRequests.mockResolvedValue([ASK]);
    answerGrantRequest.mockResolvedValue({});
    render(<InboxTab onOpen={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Decline Mail secret' }));
    await waitFor(() => expect(answerGrantRequest).toHaveBeenCalledWith(ASK, 'decline'));
    expect(await screen.findByText('Declined: Mail secret.')).toBeTruthy();
  });

  it('an answer that fails says nothing changed', async () => {
    waitingGrantRequests.mockResolvedValue([ASK]);
    answerGrantRequest.mockRejectedValue(new Error('no'));
    render(<InboxTab onOpen={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Mail secret' }));
    expect(await screen.findByText('Nothing changed: Mail secret. Try again.')).toBeTruthy();
  });
});
