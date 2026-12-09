// B-5857: the picker finds a collection by its name as typed, never says "No collections yet" for a
// selection that is in one, says each row's ticked state, and names its search box.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const listPlaces = vi.fn();
vi.mock('../../../api/collections', () => ({
  listPlaces: (...a: unknown[]) => listPlaces(...a),
  createCollection: vi.fn(),
}));
// The platform Search finds the collection whose name is typed.
vi.mock('@/hooks/useSearchChoices', () => ({
  useSearchChoices: (q: string) => (q.trim() ? (q.includes('Members') ? ['c-2'] : []) : null),
  inFoundOrder: <T,>(items: T[], found: string[] | null, idOf: (i: T) => string) =>
    found === null ? items : items.filter((i) => found.includes(idOf(i))),
}));
vi.mock('../../../hooks/useWorkspaces', () => ({ useWorkspaces: () => ({ activeWorkspaceId: 'ws-1' }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../context/auth/AuthContext', async () => { const { createContext } = await import('react'); return { AuthContext: createContext({ user: { id: 'me' } }) }; });

import { CollectionPicker } from '../CollectionPicker';
import { forgetKeptPlaces } from '../keptPlaces';

const at = '2026-11-01T00:00:00Z';
const PLACES = [
  { id: 'c-1', name: 'Notes', created_time: at },
  { id: 'c-2', name: 'Members check 202612050423', created_time: at },
];

describe('the Assign to collections picker', () => {
  beforeEach(() => { forgetKeptPlaces(); listPlaces.mockReset().mockResolvedValue(PLACES); });

  it('lists what the platform Search finds for the typed name, and nothing it does not', async () => {
    render(<CollectionPicker open onClose={() => {}} onSelect={() => {}} multiple />);
    await waitFor(() => expect(screen.getByText('Notes')).toBeTruthy());
    fireEvent.change(screen.getByRole('textbox', { name: 'Search collections' }), { target: { value: 'Members check 202612050423' } });
    expect(screen.getAllByRole('checkbox').map((r) => r.textContent)).toEqual([expect.stringContaining('Members check 202612050423')]);
  });

  it('says whether each row is ticked, some or not', async () => {
    render(<CollectionPicker open onClose={() => {}} onSelect={() => {}} multiple
                             selectedCollectionIds={['c-1']} partialCollectionIds={['c-2']} />);
    await waitFor(() => expect(screen.getByText('Notes')).toBeTruthy());
    const rows = screen.getAllByRole('checkbox');
    expect(rows[0]).toHaveAttribute('aria-checked', 'true');
    expect(rows[1]).toHaveAttribute('aria-checked', 'mixed');
  });

  it('calls an empty listing for a selection in a collection a failed read, not "No collections yet"', async () => {
    listPlaces.mockResolvedValue([]);
    render(<CollectionPicker open onClose={() => {}} onSelect={() => {}} multiple selectedCollectionIds={['c-1']} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your collections');
    expect(screen.queryByText('No collections yet')).toBeNull();
  });

  it('shows the last listing at once on the next open, while it reads again', async () => {
    const first = render(<CollectionPicker open onClose={() => {}} onSelect={() => {}} multiple />);
    await waitFor(() => expect(screen.getByText('Notes')).toBeTruthy());
    first.unmount();
    listPlaces.mockReturnValue(new Promise(() => {}));
    render(<CollectionPicker open onClose={() => {}} onSelect={() => {}} multiple />);
    expect(screen.getByText('Notes')).toBeTruthy();
    expect(screen.queryByText('Loading collections...')).toBeNull();
  });
});
