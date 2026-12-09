// The header's Ask anything box keeps a question until its chat is made, and is named for a screen
// reader. A create that fails (offline, or refused) is said by its own notice and answers null; the question stays
// in the box to send again.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const createArtifact = vi.fn();
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { name: 'A', email: 'a@example.invalid' }, logout: vi.fn() }),
}));
vi.mock('../../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ createArtifact }) }));
vi.mock('@/hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ activeWorkspaceId: 'ws-1', workspaces: [{ id: 'ws-1', name: 'Pilot' }] }),
}));
vi.mock('@/hooks/useUpgradePrompt', () => ({ useUpgradePrompt: () => {} }));
vi.mock('../../modals/SettingsModal', () => ({ default: () => null }));
vi.mock('../../modals/HelpDialog', () => ({ default: () => null }));
vi.mock('../../common/ShareDialog', () => ({ ShareDialog: () => null }));

import HeaderBar from '../MainHeader';

function ask(question: string, onArtifactCreated = vi.fn()) {
  render(<MemoryRouter><HeaderBar activeSource={null} onArtifactCreated={onArtifactCreated} /></MemoryRouter>);
  const box = screen.getByRole('textbox', { name: 'Ask anything' }) as HTMLInputElement;
  fireEvent.change(box, { target: { value: question } });
  return { box, onArtifactCreated };
}

describe('MainHeader — Ask anything', () => {
  beforeEach(() => createArtifact.mockReset());

  it('keeps the question when the chat is not made', async () => {
    createArtifact.mockResolvedValue(null);
    const { box, onArtifactCreated } = ask('What changed today?');
    await act(async () => { fireEvent.keyDown(box, { key: 'Enter' }); });
    expect(createArtifact).toHaveBeenCalledTimes(1);
    expect(box.value).toBe('What changed today?');
    expect(onArtifactCreated).not.toHaveBeenCalled();
  });

  it('clears the box and opens the chat once it is made', async () => {
    const chat = { id: 'chat-1' };
    createArtifact.mockResolvedValue(chat);
    const { box, onArtifactCreated } = ask('What changed today?');
    await act(async () => { fireEvent.keyDown(box, { key: 'Enter' }); });
    expect(box.value).toBe('');
    expect(onArtifactCreated).toHaveBeenCalledWith(chat);
  });

  it('keeps what was typed while the chat was being made', async () => {
    let made!: (a: unknown) => void;
    createArtifact.mockReturnValue(new Promise((res) => { made = res; }));
    const { box } = ask('First question');
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.change(box, { target: { value: 'Second question' } });
    await act(async () => { made({ id: 'chat-1' }); });
    expect(box.value).toBe('Second question');
  });
});
