import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const proxyToolCall = vi.fn();
const children = vi.fn();
vi.mock('../../api/mcp', () => ({ proxyToolCall: (...a: unknown[]) => proxyToolCall(...a) }));
vi.mock('../../api/artifacts', () => ({
  getListedArtifact: async () => { throw new Error('404'); },
  getArtifact: vi.fn(),
  getChildren: (id: string) => children(id),
}));
vi.mock('../../api/armTimer', () => ({ armTimer: vi.fn() }));
vi.mock('../../api/push', () => ({ pushSupported: () => false, deviceEnrolled: async () => false, enrolThisDevice: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'p-1', name: 'Ada' }, logout: vi.fn() }) }));
vi.mock('../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: [{ id: 'inbox-1', name: 'Inbox', inbox: true }], activeWorkspaceId: 'inbox-1',
                          setActiveWorkspaceId: vi.fn() }),
}));
vi.mock('../../registry/content-types', () => ({ getConnectableTypes: () => [] }));

import YouTab from '../YouTab';

const SOURCE = 'application/vnd.agience.source+json';
const said = (answer: unknown) => ({ content: [{ text: JSON.stringify(answer) }] });

// A connected source is listed under You with Disconnect: it asks first, offers to remove what the
// source brought in, and calls Iris's disconnect with the person's choice.
describe('Disconnecting a source on the phone', () => {
  beforeEach(() => {
    proxyToolCall.mockReset();
    children.mockReset();
    children.mockResolvedValue([
      { id: 's-1', content_type: SOURCE, context: JSON.stringify({ title: 'Gmail' }) },
      { id: 'm-1', content_type: 'application/vnd.agience.message+json', context: '{}' },
    ]);
  });

  it('lists the source and disconnects it, removing what it brought in when asked', async () => {
    proxyToolCall.mockResolvedValueOnce(said({ revoked: true, sources: ['s-1'], items: 3 }));
    render(<YouTab onOpen={vi.fn()} onWorkspace={vi.fn()} />);
    expect(await screen.findByText('Gmail')).toBeTruthy();
    expect(children).toHaveBeenCalledWith('inbox-1');
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(screen.getByRole('dialog', { name: 'Disconnect Gmail' })).toBeTruthy();
    expect(proxyToolCall).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: /remove what it brought in/ }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[1]);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/removed 3 items/));
    expect(proxyToolCall).toHaveBeenCalledWith('disconnect', { source_id: 's-1', remove_items: true }, 'iris');
  });

  it('says what the provider answered when it does not take the account back', async () => {
    proxyToolCall.mockResolvedValueOnce(said({ error: 'disconnect refused: the provider did not take the account back (503); nothing was removed, so try again' }));
    render(<YouTab onOpen={vi.fn()} onWorkspace={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[1]);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/nothing was removed/));
    expect(proxyToolCall).toHaveBeenCalledWith('disconnect', { source_id: 's-1', remove_items: false }, 'iris');
  });
});
