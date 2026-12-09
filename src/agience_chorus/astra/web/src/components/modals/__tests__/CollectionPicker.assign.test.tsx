// Every assign path opens the picker with one title, in sentence case, and a confirm that reads Assign.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../../api/collections', () => ({ listPlaces: async () => [], createCollection: vi.fn() }));
vi.mock('../../../hooks/useWorkspaces', () => ({ useWorkspaces: () => ({ activeWorkspaceId: 'ws-1' }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../context/auth/AuthContext', async () => { const { createContext } = await import('react'); return { AuthContext: createContext({ user: { id: 'me' } }) }; });

import { CollectionPicker } from '../CollectionPicker';
import { assignPicker } from '../../common/assignToCollections';

describe('The assign picker', () => {
  it('reads "Assign 1 artifact to collections" and its confirm reads Assign', () => {
    render(<CollectionPicker open onClose={() => {}} onSelect={() => {}} multiple {...assignPicker(1)} />);

    expect(screen.getByRole('heading', { name: 'Assign 1 artifact to collections' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Assign' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Select/ })).toBeNull();
  });

  it('counts more than one artifact', () => {
    expect(assignPicker(3).title).toBe('Assign 3 artifacts to collections');
  });
});
