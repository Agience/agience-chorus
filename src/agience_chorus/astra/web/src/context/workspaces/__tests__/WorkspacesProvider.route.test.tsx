import { describe, expect, it, vi, beforeEach } from 'vitest';
import { useEffect, useSyncExternalStore } from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import { WorkspacesProvider } from '../WorkspacesProvider';
import { useWorkspaces } from '../WorkspacesContext';

// The route and the selection, with preferences that render again when they change, as the app's
// do. The router applies a route change as a transition, so a render for another change can come
// first and see the route from before it.

const { listWorkspacesMock, workspaceMarksMock, createWorkspaceMock, prefs, access } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const prefs = {
    current: {} as Record<string, unknown>,
    update: (p: Record<string, unknown>) => {
      prefs.current = { ...prefs.current, ...p };
      listeners.forEach((l) => l());
    },
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  };
  return {
    listWorkspacesMock: vi.fn(),
    workspaceMarksMock: vi.fn(),
    createWorkspaceMock: vi.fn(),
    prefs,
    access: { handlers: new Set<(id: string) => void>() },
  };
});

vi.mock('../../../api/workspaces', () => ({
  listWorkspaces: (...args: unknown[]) => listWorkspacesMock(...args),
  workspaceMarks: (...args: unknown[]) => workspaceMarksMock(...args),
  withWorkspaceMarks: (list: { id: string }[], marks: Record<string, object>) =>
    list.map((row) => (marks[row.id] ? { ...row, ...marks[row.id] } : row)),
  MARKS_WAIT_MS: 1500,
  createWorkspace: (...args: unknown[]) => createWorkspaceMock(...args),
  updateWorkspace: vi.fn(),
  subscribeAccessChanges: (h: (id: string) => void) => {
    access.handlers.add(h);
    return () => { access.handlers.delete(h); };
  },
}));

vi.mock('../../../api/artifacts', () => ({ getArtifact: vi.fn() }));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ isAuthenticated: true, loading: false, user: { id: 'user-1' } }),
}));

vi.mock('../../../hooks/usePreferences', () => ({
  usePreferences: () => {
    const preferences = useSyncExternalStore(prefs.subscribe, () => prefs.current);
    return { preferences, isLoading: false, updatePreferences: prefs.update };
  },
}));

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const inbox = { id: 'ws-inbox', name: 'Inbox', created_by: 'user-1' };
const wsB = { id: 'ws-b', name: 'B', created_by: 'user-1' };

beforeEach(() => {
  listWorkspacesMock.mockReset();
  createWorkspaceMock.mockReset();
  workspaceMarksMock.mockReset();
  workspaceMarksMock.mockResolvedValue({ 'ws-inbox': { inbox: true } });
  access.handlers.clear();
  prefs.current = {};
  localStorage.clear();
});

/** Saves a preference each time the selection changes, as the app's views do. */
function SavesOnSelect() {
  const { activeWorkspaceId } = useWorkspaces();
  useEffect(() => {
    if (activeWorkspaceId) prefs.update({ seen: activeWorkspaceId });
  }, [activeWorkspaceId]);
  return null;
}

function Probe() {
  const { activeWorkspaceId, setActiveWorkspaceId, createWorkspace } = useWorkspaces();
  const loc = useLocation();
  const nav = useNavigate();
  return (
    <>
      <div data-testid="active">{activeWorkspaceId ?? ''}</div>
      <div data-testid="path">{loc.pathname}</div>
      <button onClick={() => setActiveWorkspaceId('ws-b')}>tab b</button>
      <button onClick={async () => {
        const ws = await createWorkspace('Untitled Workspace', '', { activate: false });
        setActiveWorkspaceId(ws.id);
      }}>new</button>
      <button onClick={() => nav(-1)}>back</button>
      <button onClick={() => nav(1)}>forward</button>
    </>
  );
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/:artifactId?" element={
          <WorkspacesProvider><SavesOnSelect /><Probe /></WorkspacesProvider>
        } />
      </Routes>
    </MemoryRouter>,
  );
}

describe('WorkspacesProvider route and selection', () => {
  // A page whose address is its own (the phone Facet's /phone) keeps it as the selection changes.
  it('leaves an unaddressed page at its own address', async () => {
    listWorkspacesMock.mockResolvedValue([inbox, wsB]);
    render(
      <MemoryRouter initialEntries={['/phone']}>
        <Routes>
          <Route path="/phone" element={<WorkspacesProvider addressed={false}><Probe /></WorkspacesProvider>} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-inbox'));
    fireEvent.click(screen.getByText('tab b'));
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-b'));
    expect(screen.getByTestId('path')).toHaveTextContent('/phone');
  });

  // A tab switch that replaced the route would make Back leave the app.
  it('keeps each open workspace in the history: Back returns to the first, Forward to the second', async () => {
    listWorkspacesMock.mockResolvedValue([inbox, wsB]);
    renderAt('/');
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/ws-inbox'));
    fireEvent.click(screen.getByText('tab b'));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/ws-b'));
    fireEvent.click(screen.getByText('back'));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/ws-inbox'));
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-inbox'));
    fireEvent.click(screen.getByText('forward'));
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-b'));
    expect(screen.getByTestId('path')).toHaveTextContent('/ws-b');
  });

  // rc.13 batch 11: with the selection following any route it saw, a render for a saved preference
  // that came before the route change saw the old route and opened that workspace again.
  it('keeps a tab click when another change renders before the route has moved', async () => {
    listWorkspacesMock.mockResolvedValue([inbox, wsB]);
    renderAt('/ws-inbox');
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-inbox'));
    fireEvent.click(screen.getByText('tab b'));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/ws-b'));
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.getByTestId('active')).toHaveTextContent('ws-b');
    expect(screen.getByTestId('path')).toHaveTextContent('/ws-b');
  });

  // The acceptance seed: a new account makes a workspace, takes its address and opens it again.
  it('opens a new workspace, and opens it again from its address', async () => {
    listWorkspacesMock.mockResolvedValue([inbox]);
    createWorkspaceMock.mockResolvedValue({ id: 'ws-new', name: 'Untitled Workspace', created_by: 'user-1' });
    const first = renderAt('/');
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-inbox'));
    fireEvent.click(screen.getByText('new'));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/ws-new'));
    listWorkspacesMock.mockResolvedValue([inbox, { id: 'ws-new', name: 'Untitled Workspace', created_by: 'user-1' }]);
    await act(async () => { access.handlers.forEach((h) => h('ws-new')); });
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.getByTestId('active')).toHaveTextContent('ws-new');
    const path = screen.getByTestId('path').textContent ?? '';
    expect(path).toBe('/ws-new');
    first.unmount();
    renderAt(path);
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-new'));
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.getByTestId('active')).toHaveTextContent('ws-new');
    expect(screen.getByTestId('path')).toHaveTextContent('/ws-new');
  });
});
