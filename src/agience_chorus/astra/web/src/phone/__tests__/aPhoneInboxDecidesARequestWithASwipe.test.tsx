import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

// jsdom may have no PointerEvent: a MouseEvent carries the same clientX.
if (!('PointerEvent' in window)) {
  (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = class extends MouseEvent {};
}

const ASKED = { grantor: 'p-1', grantee: 'deployment', on: 'release-1', actions: ['invoke'],
  until: '2026-12-16T23:00:00+00:00', uses: 1, parent: null };
const WEBAUTHN = { credential_id: 'cred-1', authenticator_data: 'YXV0aA', client_data_json: 'Y2xpZW50', signature: 'c2ln' };
const STORED = {
  s1: { content: JSON.stringify(ASKED), context: JSON.stringify({ title: 'Deploy 202612.16' }), collection_id: 'c1' },
  s2: { content: JSON.stringify({ ...ASKED, sig: { webauthn: WEBAUTHN } }), context: '{}', collection_id: 'c1' },
  s3: { content: JSON.stringify({ ...ASKED, grantor: 'someone-else' }), context: '{}', collection_id: 'c1' },
};
let stored: Record<string, { content: string; context: string; collection_id: string }> = { ...STORED };

const answerStoredSlip = vi.fn();
const signSlipAtOrigin = vi.fn();
const createArtifact = vi.fn();
const SLIP = 'application/vnd.agience.permission-slip+json';
let feedFails = false;
vi.mock('../../api/feed', async (real) => ({
  ...(await real<typeof import('../../api/feed')>()),
  // One read of the feed answers every slip; a slip is read again only when it is answered. The node
  // marks `needs` on a slip that waits on the person: unsigned, naming them as grantor.
  readFeed: async () => {
    if (feedFails) throw new Error('network');
    const waits = (a: { content: string }) => {
      const slip = JSON.parse(a.content);
      return slip.grantor === 'p-1' && !slip.sig && slip.actions?.length ? 'asks your approval' : undefined;
    };
    return { items: Object.entries(stored).map(([id, a]) => ({ id, content_type: SLIP, ...a, needs: waits(a) })), next: null };
  },
}));
vi.mock('../../api/artifacts', () => ({
  readArtifactVersion: async (id: string) => ({ artifact: { id, ...stored[id] }, etag: '"v1"' }),
  createArtifact: (...a: unknown[]) => createArtifact(...a),
}));
vi.mock('../../api/slips', async (real) => ({
  ...(await real<typeof import('../../api/slips')>()),
  answerStoredSlip: (...a: unknown[]) => answerStoredSlip(...a),
  signSlipAtOrigin: (...a: unknown[]) => signSlipAtOrigin(...a),
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'p-1' } }) }));

import InboxTab from '../InboxTab';
import { slipRevoking } from '../../api/slips';

/** The answer, saved on the slip's artifact as Mantle would save it. */
const saves = (signed: object) => async () => { stored = { ...stored, s1: { ...stored.s1, content: JSON.stringify(signed) } }; return signed; };

beforeEach(() => { feedFails = false; stored = { ...STORED }; answerStoredSlip.mockReset(); signSlipAtOrigin.mockReset(); createArtifact.mockReset(); });

// The phone Inbox lists the unsigned slips that name the person as grantor. A swipe right approves:
// the slip is signed at Origin's signing screen and saved on its artifact; Undo signs its revoke,
// kept beside it. Decline signs the slip's decline, with no Undo.
describe('the phone Inbox', () => {
  it('lists what waits on the person, approves with a swipe, and undoes with a revoke', async () => {
    const signed = { ...ASKED, sig: { webauthn: WEBAUTHN } };
    answerStoredSlip.mockImplementation(saves(signed));
    render(<InboxTab onOpen={vi.fn()} />);
    const card = await screen.findByRole('article', { name: 'Deploy 202612.16' });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(card.textContent).toContain('It lets deployment invoke on release-1');

    fireEvent.pointerDown(card, { clientX: 20 });
    fireEvent.pointerUp(card, { clientX: 140 });
    await waitFor(() => expect(answerStoredSlip).toHaveBeenCalledWith('s1', ASKED, '"v1"', 'approve'));
    expect(await screen.findByText('Approved: Deploy 202612.16.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('article')).toBeNull());

    const revoke = await slipRevoking(signed);
    signSlipAtOrigin.mockResolvedValue({ ...revoke, sig: { webauthn: WEBAUTHN } });
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(signSlipAtOrigin).toHaveBeenCalledWith(revoke, 'approve');
    await waitFor(() => expect(createArtifact).toHaveBeenCalled());
    const [collection, context, content] = createArtifact.mock.calls[0];
    expect(collection).toBe('c1');
    expect(JSON.parse(context as string).content_type).toBe('application/vnd.agience.permission-slip+json');
    expect(JSON.parse(content as string).revokes).toBe(revoke.revokes);
    expect(await screen.findByText('Undone: Deploy 202612.16.')).toBeTruthy();
  });

  it('declines with a swipe left, and a decline has no Undo', async () => {
    answerStoredSlip.mockImplementation(saves({ ...ASKED, actions: [], does: { op: 'sign', args: 'ab' }, sig: { webauthn: WEBAUTHN } }));
    render(<InboxTab onOpen={vi.fn()} />);
    const card = await screen.findByRole('article', { name: 'Deploy 202612.16' });
    fireEvent.pointerDown(card, { clientX: 200 });
    fireEvent.pointerUp(card, { clientX: 60 });
    await waitFor(() => expect(answerStoredSlip).toHaveBeenCalledWith('s1', ASKED, '"v1"', 'decline'));
    expect(await screen.findByText('Declined: Deploy 202612.16.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('says a failed read and reads again on Retry, never showing an empty Inbox for it', async () => {
    feedFails = true;
    render(<InboxTab onOpen={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toContain('could not be read');
    expect(screen.queryByText('Nothing waits on you.')).toBeNull();
    feedFails = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('article', { name: 'Deploy 202612.16' })).toBeTruthy();
  });

  it('answers with a tap as a swipe does, and a short drag answers nothing', async () => {
    answerStoredSlip.mockReturnValue(new Promise(() => undefined));
    render(<InboxTab onOpen={vi.fn()} />);
    const card = await screen.findByRole('article', { name: 'Deploy 202612.16' });
    fireEvent.pointerDown(card, { clientX: 20 });
    fireEvent.pointerUp(card, { clientX: 60 });
    expect(answerStoredSlip).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(answerStoredSlip).toHaveBeenCalledWith('s1', ASKED, '"v1"', 'decline'));
  });
});
