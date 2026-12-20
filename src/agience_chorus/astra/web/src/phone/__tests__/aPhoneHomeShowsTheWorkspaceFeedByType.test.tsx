import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const artifacts = [
  { id: 'w1', content_type: 'text/plain', context: JSON.stringify({ title: 'Weekly order' }),
    content: '', state: 'committed', modified_time: '2026-12-16T11:00:00Z' },
  { id: 'n1', content_type: 'text/markdown', context: JSON.stringify({ title: 'Tasting notes' }),
    description: 'Squash soup needs more acid.', content: '', state: 'committed', modified_time: '2026-12-16T10:00:00Z' },
  { id: 's1', content_type: 'application/vnd.agience.schedule+json', context: JSON.stringify({ title: 'Tasting notes' }),
    content: '', state: 'committed', modified_time: '2026-12-16T09:00:00Z' },
];

const searchWorkspace = vi.fn();
vi.mock('../../api/search', () => ({ searchWorkspace: (r: unknown) => searchWorkspace(r), searchGlobal: vi.fn() }));
vi.mock('../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ artifacts }) }));
// The Inbox and its badge read the feed: empty unless a test sets rows.
let feedRows: Record<string, unknown>[] = [];
vi.mock('../../api/feed', async (real) => ({
  ...(await real<typeof import('../../api/feed')>()), readFeed: async () => ({ items: feedRows, next: null }),
}));
// Crystal's view of the workspace leaves the schedule apart; Home shows the view.
vi.mock('../../hooks/useContainerView', () => ({
  useContainerView: () => ({ view: { artifacts: artifacts.slice(0, 2) }, reload: () => undefined }),
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'p-1' } }) }));
vi.mock('../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: [{ id: 'k', name: 'Kitchen' }], activeWorkspace: { id: 'k', name: 'Kitchen' },
                          activeWorkspaceId: 'k', setActiveWorkspaceId: () => undefined }),
}));
vi.mock('../../registry/content-types', () => {
  const note = { id: 'note', content_type: 'text/markdown', label: 'Note', color: '#1D4ED8' };
  const text = { id: 'text', content_type: 'text/plain', label: 'Text', color: '#5F5B6B' };
  const schedule = { id: 'schedule', content_type: 'application/vnd.agience.schedule+json', label: 'Schedule',
                     color: '#5F5B6B', audience: 'platform' };
  return {
    getSearchableTypes: () => [note, text],
    getContentType: (a: { content_type?: string }) =>
      (a.content_type === 'text/markdown' ? note : a.content_type === schedule.content_type ? schedule : text),
  };
});

import PhoneFacet from '../PhoneFacet';
import { AuthContext } from '../../context/auth/AuthContext';
import { ago } from '../ago';

// The phone Facet's Home: the active workspace's view as Crystal runs it (its artifacts in its own order,
// what the types set apart left out), each with its type's label from the registry. A type chip asks
// Mantle's search for that type within the workspace; the Facet itself filters and sorts nothing.
describe('a phone Home shows the workspace feed by type', () => {
  it('says how long ago, as a person does', () => {
    const now = Date.parse('2026-12-16T12:00:00Z');
    expect(ago('2026-12-16T11:48:00Z', now)).toBe('12 min ago');
    expect(ago('2026-12-16T09:00:00Z', now)).toBe('3 h ago');
    expect(ago('2026-12-15T06:00:00Z', now)).toBe('Yesterday');
    expect(ago(undefined, now)).toBe('');
  });

  it('shows the workspace, the Ask bar and its artifacts with their type', () => {
    render(<PhoneFacet />);
    expect(screen.getByRole('button', { name: 'Ask anything in Kitchen' })).toBeTruthy();
    expect(screen.getAllByRole('article')).toHaveLength(2);    // not the schedule: the view sets it apart
    expect(screen.queryByText('Schedule')).toBeNull();
    expect(screen.getByText('Note')).toBeTruthy();
    expect(screen.getByText('Squash soup needs more acid.')).toBeTruthy();
  });

  it('asks Mantle for one type within the workspace, and All shows the workspace again', async () => {
    searchWorkspace.mockResolvedValue({ artifacts: [artifacts[1]] });
    render(<PhoneFacet />);
    fireEvent.click(screen.getByRole('button', { name: 'Types' }));
    fireEvent.click(screen.getByRole('dialog', { name: 'Show a type' }).querySelectorAll('button')[0]);
    expect(searchWorkspace).toHaveBeenCalledWith({ query_text: '', collection_id: 'k', types: ['text/markdown'] });
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
    expect(screen.getByText('Tasting notes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('badges the Inbox with what needs the person and nothing else', async () => {
    feedRows = [
      { id: 'r1', content_type: 'application/vnd.agience.permission-slip+json', context: { title: 'Deploy' },
        content: JSON.stringify({ grantor: 'p-1', actions: ['invoke'] }), why: 'k', needs: 'asks your approval' },
      { id: 'x1', content_type: 'application/vnd.agience.notice+json', context: { title: 'Due', about: 'w1' }, why: 'inbox',
        needs: 'in your Inbox' },
      { id: 'w9', content_type: 'text/plain', context: { title: 'Just news' }, why: 'k' },
    ];
    render(<AuthContext.Provider value={{ user: { id: 'p-1' } } as never}><PhoneFacet /></AuthContext.Provider>);
    expect(await screen.findByLabelText('2 waiting')).toBeTruthy();
    feedRows = [];
  });

  it('switches tabs from the bar', async () => {
    render(<PhoneFacet />);
    const inbox = screen.getByRole('navigation', { name: 'Main' }).querySelectorAll('button')[3];
    fireEvent.click(inbox);
    expect(inbox.getAttribute('aria-current')).toBe('page');
    expect(await screen.findByText('Nothing waits on you.')).toBeTruthy();
  });
});
