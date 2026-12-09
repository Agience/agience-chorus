// A collection created from the picker is ticked beside those already ticked, and is announced as
// every created artifact is, so the sidebar and other lists show it at once. A failed listing says so.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const listPlaces = vi.fn();
const createCollection = vi.fn();
vi.mock('../../../api/collections', () => ({
  listPlaces: (...a: unknown[]) => listPlaces(...a),
  createCollection: (...a: unknown[]) => createCollection(...a),
}));
vi.mock('../../../hooks/useWorkspaces', () => ({ useWorkspaces: () => ({ activeWorkspaceId: 'ws-1' }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../context/auth/AuthContext', async () => { const { createContext } = await import('react'); return { AuthContext: createContext({ user: { id: 'me' } }) }; });

import { ARTIFACT_CHANGED_EVENT, changeOf } from '@/constants/strings';
import { CollectionPicker } from '../CollectionPicker';
import { forgetKeptPlaces } from '../keptPlaces';

const at = '2026-11-01T00:00:00Z';

describe('Creating a collection from the picker', () => {
  beforeEach(() => { forgetKeptPlaces(); });
  beforeEach(() => {
    listPlaces.mockReset().mockResolvedValue([
      { id: 'c-1', name: 'Notes', created_time: at },
      { id: 'c-2', name: 'Plans', created_time: at },
    ]);
    createCollection.mockReset().mockResolvedValue({ id: 'c-new', name: 'Ideas', created_time: at });
  });

  it('keeps the other ticks, ticks the new one, and announces it', async () => {
    const heard: string[] = [];
    const hear = (e: Event) => { const c = changeOf(e); if (c) heard.push(c.id); };
    window.addEventListener(ARTIFACT_CHANGED_EVENT, hear);
    const onSelect = vi.fn();
    render(<CollectionPicker open onClose={() => {}} onSelect={onSelect} multiple selectedCollectionIds={['c-1', 'c-2']} />);
    await waitFor(() => expect(screen.getByText('Plans')).toBeTruthy());
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /new collection/i }));
    await user.type(screen.getByPlaceholderText(/collection name/i), 'Ideas{Enter}');
    await waitFor(() => expect(screen.getByText('Ideas')).toBeTruthy());
    expect(heard).toEqual(['c-new']);
    await user.click(screen.getByRole('button', { name: /select/i }));
    expect(onSelect.mock.calls[0][0].sort()).toEqual(['c-1', 'c-2', 'c-new']);
    window.removeEventListener(ARTIFACT_CHANGED_EVENT, hear);
  });

  it('says so when the listing fails, rather than showing an empty list', async () => {
    listPlaces.mockReset().mockRejectedValue(new Error('offline'));
    render(<CollectionPicker open onClose={() => {}} onSelect={vi.fn()} multiple />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not load/i);
  });
});
