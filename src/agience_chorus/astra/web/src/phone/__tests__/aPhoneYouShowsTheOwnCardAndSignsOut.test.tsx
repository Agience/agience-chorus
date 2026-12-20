import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const card = { id: 'e97a4371-bd2d-53f3-98ba-452a337d47d4', content_type: 'application/vnd.agience.person+json',
               context: JSON.stringify({ title: 'Ada Lovelace' }), content: 'Analyst', state: 'committed',
               modified_time: '2026-12-16T10:00:00Z' };

const read = vi.fn();
const logout = vi.fn();
const setActiveWorkspaceId = vi.fn();
vi.mock('../../hooks/useContainerView', () => ({ useContainerView: (_c: string, _ch: unknown, held: unknown[]) => ({ view: { artifacts: held }, reload: () => undefined }) }));
vi.mock('../../api/artifacts', () => ({ getListedArtifact: (id: string) => read(id) }));
vi.mock('../../api/search', () => ({ searchGlobal: vi.fn(), searchWorkspace: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'p-1', name: 'Ada Lovelace', email: 'ada@example.test' }, logout }),
}));
vi.mock('../../context/share/useShare', () => ({ useShare: () => null }));
vi.mock('../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ artifacts: [] }) }));
vi.mock('../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: [{ id: 'k', name: 'Kitchen' }, { id: 'g', name: 'Garden' }],
                          activeWorkspace: { id: 'k', name: 'Kitchen' }, activeWorkspaceId: 'k',
                          setActiveWorkspaceId }),
}));
vi.mock('../../registry/viewer-map', () => ({
  defaultFactory: async () => ({ default: ({ artifact }: { artifact: { content: string } }) => <p>viewer: {artifact.content}</p> }),
}));
vi.mock('../../registry/content-types', () => {
  const person = { id: 'person', content_type: 'application/vnd.agience.person+json', label: 'Person', color: '#06b6d4' };
  return { getSearchableTypes: () => [person], getContentType: () => person, getConnectableTypes: () => [] };
});

import PhoneFacet from '../PhoneFacet';
import { ownCardIds } from '../ownCard';

// You on the phone: the person's own card (the Person artifact Mantle made at their first sign-in,
// at the id Mantle gives it), which opens full screen like any artifact; their workspaces; Sign out.
describe('You on the phone', () => {
  it('names the card ids as Mantle does', () => {
    expect(ownCardIds('p-1')).toEqual(['28888959-2eae-5fca-8917-b01c1ae94187',
                                       'e97a4371-bd2d-53f3-98ba-452a337d47d4']);
  });

  it('shows the own card, opens it, switches workspace and signs out', async () => {
    read.mockImplementation(async (id: string) => {
      if (id === card.id) return card;
      throw new Error('404');
    });
    render(<PhoneFacet />);
    fireEvent.click(screen.getByRole('button', { name: /^You$/ }));
    expect(screen.getByText(/ada@example\.test/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Ada Lovelace' }));
    await waitFor(() => expect(screen.getByText('viewer: Analyst')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    fireEvent.click(screen.getByRole('button', { name: 'Garden' }));
    expect(setActiveWorkspaceId).toHaveBeenCalledWith('g');
    fireEvent.click(screen.getByRole('button', { name: /^You$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(logout).toHaveBeenCalled();
  });
});
