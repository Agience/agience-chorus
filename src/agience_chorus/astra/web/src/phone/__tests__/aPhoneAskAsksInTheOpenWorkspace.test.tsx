import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const createArtifact = vi.fn();
vi.mock('../../hooks/useContainerView', () => ({ useContainerView: (_c: string, _ch: unknown, held: unknown[]) => ({ view: { artifacts: held }, reload: () => undefined }) }));
vi.mock('../../api/search', () => ({ searchWorkspace: vi.fn(), searchGlobal: vi.fn() }));
vi.mock('../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ artifacts: [], createArtifact }) }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'p-1' } }) }));
vi.mock('../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: [{ id: 'k', name: 'Kitchen' }], activeWorkspace: { id: 'k', name: 'Kitchen' },
                          activeWorkspaceId: 'k', setActiveWorkspaceId: () => undefined }),
}));
vi.mock('../../registry/content-types', () => {
  const chat = { id: 'chat', content_type: 'application/vnd.agience.chat+json', label: 'Chat', color: '#1D4ED8' };
  return { getSearchableTypes: () => [chat], getContentType: () => chat };
});
vi.mock('../ArtifactView', () => ({
  default: ({ artifact }: { artifact: { id: string } }) => <div>open {artifact.id}</div>,
}));

import PhoneFacet from '../PhoneFacet';

// The phone Home's Ask bar asks: its question becomes a chat in the open workspace, which opens at once,
// where the answer comes. A failed create keeps the question to send again.
describe('a phone Ask asks in the open workspace', () => {
  it('makes the question a chat in the workspace and opens it', async () => {
    createArtifact.mockResolvedValueOnce({ id: 'c1' });
    render(<PhoneFacet />);
    fireEvent.click(screen.getByRole('button', { name: 'Ask anything in Kitchen' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Ask anything in Kitchen' }),
                     { target: { value: 'What is on the weekly order?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(screen.getByText('open c1')).toBeTruthy());
    const made = createArtifact.mock.calls[0][0];
    expect(made.content).toBe('What is on the weekly order?');
    expect(JSON.parse(made.context).chat.workspace_id).toBe('k');
    expect(screen.queryByRole('dialog', { name: 'Ask in Kitchen' })).toBeNull();
  });

  it('keeps the question when the chat cannot be made', async () => {
    createArtifact.mockClear();
    createArtifact.mockResolvedValueOnce(null);
    render(<PhoneFacet />);
    fireEvent.click(screen.getByRole('button', { name: 'Ask anything in Kitchen' }));
    const box = screen.getByRole('textbox', { name: 'Ask anything in Kitchen' }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'Still there?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(createArtifact).toHaveBeenCalledTimes(1));
    expect(box.value).toBe('Still there?');
  });
});
