import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import { WorkspacesProvider } from '../WorkspacesProvider';
import { useWorkspaces } from '../WorkspacesContext';

const { listWorkspacesMock, workspaceMarksMock, createWorkspaceMock, toastErrorMock, prefs, access } = vi.hoisted(() => ({
  listWorkspacesMock: vi.fn(),
  workspaceMarksMock: vi.fn(),
  createWorkspaceMock: vi.fn(),
  toastErrorMock: vi.fn(),
  prefs: { current: {} as Record<string, unknown>, update: (() => {}) as (p: Record<string, unknown>) => void },
  access: { handlers: new Set<(id: string) => void>() },
}));

vi.mock('../../../api/workspaces', () => ({
  listWorkspaces: (...args: unknown[]) => listWorkspacesMock(...args),
  workspaceMarks: (...args: unknown[]) => workspaceMarksMock(...args),
  // As the module does it: fields added by id, no row dropped or moved.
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

const { getArtifactMock } = vi.hoisted(() => ({ getArtifactMock: vi.fn() }));
vi.mock('../../../api/artifacts', () => ({
  getArtifact: (...args: unknown[]) => getArtifactMock(...args),
}));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ isAuthenticated: true, loading: false, user: { id: 'user-1' } }),
}));

vi.mock('../../../hooks/usePreferences', () => ({
  usePreferences: () => ({ preferences: prefs.current, isLoading: false, updatePreferences: prefs.update }),
}));

vi.mock('sonner', () => ({
  toast: { error: (...args: unknown[]) => toastErrorMock(...args), success: vi.fn() },
}));

beforeEach(() => {
  workspaceMarksMock.mockReset();
  workspaceMarksMock.mockResolvedValue({});
});

const serverRefusal = (detail: string) => Object.assign(new Error('Request failed with status code 403'), {
  response: { status: 403, data: { detail } },
});

const rejected = vi.fn();

function CreateButton() {
  const { createWorkspace } = useWorkspaces();
  return <button onClick={() => { createWorkspace('W', '').catch(rejected); }}>create</button>;
}

/** The workspaces the provider lists, by id. */
function Listed() {
  return <span data-testid="listed">{useWorkspaces().workspaces.map((w) => w.id).join(' ')}</span>;
}

function renderProvider() {
  return render(
    <MemoryRouter>
      <WorkspacesProvider>
        <CreateButton />
      </WorkspacesProvider>
    </MemoryRouter>,
  );
}

describe('WorkspacesProvider failures', () => {
  beforeEach(() => {
    listWorkspacesMock.mockReset();
    listWorkspacesMock.mockResolvedValue([]);
    createWorkspaceMock.mockReset();
    toastErrorMock.mockReset();
    rejected.mockReset();
    access.handlers.clear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('toasts the server detail when the workspace list fails to load', async () => {
    listWorkspacesMock.mockRejectedValue(serverRefusal('Not allowed'));
    renderProvider();
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith(
      'Could not load workspaces', { description: 'Not allowed' },
    ), { timeout: 6000 });
  }, 10000);

  it('toasts the server detail and rethrows when create fails', async () => {
    listWorkspacesMock.mockResolvedValueOnce([]);
    createWorkspaceMock.mockRejectedValueOnce(serverRefusal('Workspace limit reached'));
    renderProvider();

    fireEvent.click(screen.getByText('create'));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith(
      'Could not create workspace', { description: 'Workspace limit reached' },
    ));
    await waitFor(() => expect(rejected).toHaveBeenCalledTimes(1));
  });

  it('falls back to the error message when the server gave no detail', async () => {
    listWorkspacesMock.mockRejectedValue(new Error('Network Error'));
    renderProvider();
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith(
      'Could not load workspaces', { description: 'Network Error' },
    ), { timeout: 6000 });
  }, 10000);

  // A list read that fails once (a service slow to answer) left the session with no workspace and
  // no New controls until a reload. The first read is tried again.
  it('tries the first list read again when it fails once, and loads the list', async () => {
    listWorkspacesMock.mockRejectedValueOnce(new Error('timeout of 15000ms exceeded'));
    listWorkspacesMock.mockResolvedValue([{ id: 'inbox-1', name: 'Inbox' }]);
    function Count() {
      const { workspaces } = useWorkspaces();
      return <div data-testid="count">{workspaces.length}</div>;
    }
    render(<MemoryRouter><WorkspacesProvider><Count /></WorkspacesProvider></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'), { timeout: 4000 });
    expect(listWorkspacesMock).toHaveBeenCalledTimes(2);
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  }, 10000);

  it('keeps the error on screen with Retry after three failed reads, and Retry loads the list', async () => {
    listWorkspacesMock.mockRejectedValue(new Error('Network Error'));
    function Count() {
      const { workspaces } = useWorkspaces();
      return <div data-testid="count">{workspaces.length}</div>;
    }
    render(<MemoryRouter><WorkspacesProvider><Count /></WorkspacesProvider></MemoryRouter>);
    const alert = await screen.findByRole('alert', {}, { timeout: 6000 });
    expect(alert).toHaveTextContent('Could not load workspaces: Network Error');
    expect(listWorkspacesMock).toHaveBeenCalledTimes(3);
    listWorkspacesMock.mockResolvedValue([{ id: 'inbox-1', name: 'Inbox' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  }, 12000);

  it('clears the error when another read loads the list after three failed reads', async () => {
    listWorkspacesMock.mockRejectedValue(new Error('Network Error'));
    function Count() { return <div data-testid="count">{useWorkspaces().workspaces.length}</div>; }
    render(<MemoryRouter><WorkspacesProvider><Count /></WorkspacesProvider></MemoryRouter>);
    await screen.findByRole('alert', {}, { timeout: 6000 });
    expect(listWorkspacesMock).toHaveBeenCalledTimes(3);
    listWorkspacesMock.mockResolvedValue([{ id: 'inbox-1', name: 'Inbox' }]);
    access.handlers.forEach((h) => h('inbox-1'));
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  }, 12000);
});

describe('WorkspacesProvider deep links', () => {
  beforeEach(() => {
    listWorkspacesMock.mockReset();
    listWorkspacesMock.mockResolvedValue([]);
    toastErrorMock.mockReset();
    prefs.current = {};
    prefs.update = () => {};
    localStorage.clear();
  });

  function ActiveId() {
    const { activeWorkspaceId } = useWorkspaces();
    return <div data-testid="active">{activeWorkspaceId ?? ''}</div>;
  }

  function renderAt(url: string) {
    return render(
      <MemoryRouter initialEntries={[url]}>
        <WorkspacesProvider>
          <ActiveId />
        </WorkspacesProvider>
      </MemoryRouter>,
    );
  }

  // 2026-10-13, a tester opened a shared workspace link before being invited and saw their own
  // Inbox with no word that the link had not worked.
  it('says so when the link names a workspace this account cannot reach', async () => {
    listWorkspacesMock.mockResolvedValue([{ id: 'inbox-1', name: 'Inbox' }]);
    renderAt('/?workspace=shared-ws');
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith(
      "You can't open this workspace", expect.objectContaining({ description: expect.stringContaining('invitation') }),
    ));
    expect(screen.getByTestId('active')).toHaveTextContent('inbox-1');
  });

  it('opens the linked workspace when this account holds it', async () => {
    listWorkspacesMock.mockResolvedValueOnce([{ id: 'inbox-1', name: 'Inbox' }, { id: 'shared-ws', name: 'S' }]);
    renderAt('/?workspace=shared-ws');
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('shared-ws'));
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  // 2026-10-23, a tester claimed a Viewer invite; the claim page navigated to the workspace with
  // the list loaded before the claim, and the app said it had not been shared with them.
  it('reads the list again before refusing a link the loaded list does not hold', async () => {
    listWorkspacesMock
      .mockResolvedValueOnce([{ id: 'inbox-1', name: 'Inbox' }])
      .mockResolvedValueOnce([{ id: 'inbox-1', name: 'Inbox' }, { id: 'shared-ws', name: 'S' }]);
    renderAt('/?workspace=shared-ws');
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('shared-ws'));
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it('docks a linked workspace that is not yet a tab, and keeps it selected', async () => {
    const updates: Record<string, unknown>[] = [];
    prefs.current = { browser: { dockedWorkspaceCardIds: ['inbox-1'] } };
    prefs.update = (p) => { updates.push(p); };
    listWorkspacesMock.mockResolvedValue([{ id: 'inbox-1', name: 'Inbox' }, { id: 'shared-ws', name: 'S' }]);
    renderAt('/?workspace=shared-ws');
    await waitFor(() => expect(updates).toContainEqual(
      { browser: { dockedWorkspaceCardIds: ['inbox-1', 'shared-ws'] } }));
    expect(screen.getByTestId('active')).toHaveTextContent('shared-ws');
  });
});

describe('WorkspacesProvider opens a new workspace', () => {
  // BUG-058 (2026-11-10): "New workspace" made it (201) and then showed the Inbox: the selection ran
  // before the preference that docks it came back, and fell back to a docked tab.
  function NewWorkspace() {
    const { createWorkspace, setActiveWorkspaceId, activeWorkspaceId, workspaces } = useWorkspaces();
    return (
      <>
        <div data-testid="active">{activeWorkspaceId ?? ''}</div>
        <div data-testid="count">{workspaces.length}</div>
        <button onClick={async () => {
          const ws = await createWorkspace('Untitled Workspace', '', { activate: false });
          setActiveWorkspaceId(ws.id);
        }}>new</button>
      </>
    );
  }

  it('keeps the new workspace selected while its tab is being docked', async () => {
    listWorkspacesMock.mockReset();
    createWorkspaceMock.mockReset();
    localStorage.clear();
    const updates: Record<string, unknown>[] = [];
    prefs.current = { browser: { dockedWorkspaceCardIds: ['inbox-1'] } };
    prefs.update = (p) => { updates.push(p); };   // the docked list does not come back yet
    listWorkspacesMock.mockResolvedValue([{ id: 'inbox-1', name: 'Inbox' }]);
    createWorkspaceMock.mockResolvedValue({ id: 'new-ws', name: 'Untitled Workspace' });
    render(<MemoryRouter><WorkspacesProvider><NewWorkspace /></WorkspacesProvider></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('inbox-1'));

    fireEvent.click(screen.getByText('new'));
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('2'));
    await waitFor(() => expect(updates).toContainEqual(
      { browser: { dockedWorkspaceCardIds: ['inbox-1', 'new-ws'] } }));
    expect(screen.getByTestId('active')).toHaveTextContent('new-ws');
  });
});

describe('WorkspacesProvider selection on load', () => {
  beforeEach(() => {
    listWorkspacesMock.mockReset();
    listWorkspacesMock.mockResolvedValue([]);
    prefs.current = {};
    prefs.update = () => {};
    localStorage.clear();
  });

  function ActiveId() {
    const { activeWorkspaceId, setActiveWorkspaceId } = useWorkspaces();
    return <button data-testid="active" onClick={() => setActiveWorkspaceId('qa-ws')}>{activeWorkspaceId ?? ''}</button>;
  }

  const list = [
    // The id that sorts first is not the Inbox: the order `/artifacts/visible` returns.
    { id: '73459b53-qa', name: 'QA', created_by: 'user-1', created_time: '2026-10-13T00:00:00Z' },
    { id: 'f7d56caf-inbox', name: 'Inbox', created_by: 'user-1', created_time: '2026-10-01T00:00:00Z', inbox: true },
    { id: 'qa-ws', name: 'Other', created_by: 'user-1', created_time: '2026-10-14T00:00:00Z' },
  ];

  function renderRoot() {
    return render(
      <MemoryRouter initialEntries={['/']}>
        <WorkspacesProvider>
          <ActiveId />
        </WorkspacesProvider>
      </MemoryRouter>,
    );
  }

  // 2026-10-23, a tester: with the Inbox selected, a reload selected the workspace sorting first.
  it('selects the Inbox, not the first workspace by id', async () => {
    listWorkspacesMock.mockResolvedValue(list);
    renderRoot();
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('f7d56caf-inbox'));
  });

  it('reopens the tab last selected', async () => {
    listWorkspacesMock.mockResolvedValue(list);
    const first = renderRoot();
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('f7d56caf-inbox'));
    fireEvent.click(screen.getByTestId('active'));
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('qa-ws'));
    first.unmount();
    renderRoot();
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('qa-ws'));
  });
});

// 2026-10-29, a tester: a workspace made as a card could not be opened as a tab or found with Ctrl+K
// until a refresh, and a rename kept the old name there.
describe('WorkspacesProvider follows changes saved elsewhere', () => {
  beforeEach(() => { listWorkspacesMock.mockReset(); listWorkspacesMock.mockResolvedValue([{ id: 'ws-1', created_by: 'user-1' }]); });

  it.each([
    ['a new workspace', { id: 'ws-new', content_type: 'application/vnd.agience.workspace+json' }],
    ['a listed workspace renamed', { id: 'ws-1', context: '{"title":"Renamed"}' }],
  ])('reads the list again for %s', async (_name, change) => {
    const { announceArtifactChange } = await import('../../../constants/strings');
    render(<MemoryRouter><WorkspacesProvider><Listed /></WorkspacesProvider></MemoryRouter>);
    // The provider knows ws-1 as listed only once the first read has been applied, not when it is
    // asked for; a rename announced before then is not of a listed workspace.
    await waitFor(() => expect(screen.getByTestId('listed')).toHaveTextContent('ws-1'));
    announceArtifactChange(change);
    await waitFor(() => expect(listWorkspacesMock).toHaveBeenCalledTimes(2));
  });

  it('does not for an ordinary card', async () => {
    const { announceArtifactChange } = await import('../../../constants/strings');
    renderProvider();
    await waitFor(() => expect(listWorkspacesMock).toHaveBeenCalledTimes(1));
    announceArtifactChange({ id: 'note-1', context: '{"content_type":"text/plain"}' });
    await new Promise((r) => setTimeout(r, 50));
    expect(listWorkspacesMock).toHaveBeenCalledTimes(1);
  });
});

// A claimed invitation is applied at Mantle a few seconds after the claim, so a list read at load
// can miss the workspace it shares. Mantle announces the grant; the list is read again.
describe('WorkspacesProvider follows grants applied at Mantle', () => {
  beforeEach(() => { listWorkspacesMock.mockReset(); listWorkspacesMock.mockResolvedValue([]); access.handlers.clear(); });

  it('reads the list again when access to an item changes, and stops on unmount', async () => {
    listWorkspacesMock
      .mockResolvedValueOnce([{ id: 'inbox-1', name: 'Inbox' }])
      .mockResolvedValueOnce([{ id: 'inbox-1', name: 'Inbox' }, { id: 'shared-ws', name: 'S' }]);
    function Count() { return <div data-testid="count">{useWorkspaces().workspaces.length}</div>; }
    const view = render(<MemoryRouter><WorkspacesProvider><Count /></WorkspacesProvider></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));
    expect(access.handlers.size).toBe(1);
    access.handlers.forEach((h) => h('shared-ws'));
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('2'));
    view.unmount();
    expect(access.handlers.size).toBe(0);
  });

  it('keeps the newest read when an older one answers last', async () => {
    let answerFirst: (v: unknown) => void = () => {};
    listWorkspacesMock
      .mockReturnValueOnce(new Promise((resolve) => { answerFirst = resolve; }))
      .mockResolvedValueOnce([{ id: 'inbox-1', name: 'Inbox' }, { id: 'shared-ws', name: 'S' }]);
    function Count() { return <div data-testid="count">{useWorkspaces().workspaces.length}</div>; }
    render(<MemoryRouter><WorkspacesProvider><Count /></WorkspacesProvider></MemoryRouter>);
    await waitFor(() => expect(access.handlers.size).toBe(1));
    access.handlers.forEach((h) => h('shared-ws'));
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('2'));
    await act(async () => { answerFirst([{ id: 'inbox-1', name: 'Inbox' }]); });
    expect(screen.getByTestId('count')).toHaveTextContent('2');
  });
});

// 2026-11-08, the local check: a workspace opened by its tab left the route at `/`, so Share in
// the header refused ("The open page is not this workspace"). Opening a workspace by tab puts its
// id in the route, which is where the Share dialog takes the shared item from (review 14).
describe('WorkspacesProvider keeps the route on the open workspace', () => {
  beforeEach(() => {
    listWorkspacesMock.mockReset();
    listWorkspacesMock.mockResolvedValue([]);
    toastErrorMock.mockReset();
    prefs.current = {};
    prefs.update = () => {};
    localStorage.clear();
  });

  function Probe() {
    const { activeWorkspaceId, setActiveWorkspaceId } = useWorkspaces();
    const loc = useLocation();
    return (
      <>
        <div data-testid="active">{activeWorkspaceId ?? ''}</div>
        <div data-testid="path">{loc.pathname}</div>
        <button onClick={() => setActiveWorkspaceId('ws-b')}>tab b</button>
      </>
    );
  }

  function renderRouted(url: string) {
    return render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/:artifactId?" element={<WorkspacesProvider><Probe /></WorkspacesProvider>} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('names the workspace selected on load in the route', async () => {
    listWorkspacesMock.mockResolvedValue([{ id: 'ws-a', name: 'Inbox' }, { id: 'ws-b', name: 'B' }]);
    renderRouted('/');
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-a'));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/ws-a'));
  });

  it('puts a workspace opened by its tab in the route', async () => {
    listWorkspacesMock.mockResolvedValue([{ id: 'ws-a', name: 'Inbox' }, { id: 'ws-b', name: 'B' }]);
    renderRouted('/ws-a');
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-a'));
    fireEvent.click(screen.getByText('tab b'));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/ws-b'));
    expect(screen.getByTestId('active')).toHaveTextContent('ws-b');
  });
});

// FR-030: any artifact can be shared, so a link can name one that is not a workspace. 2026-11-14,
// 71/test: an invitee who claimed one, and its owner opening its link, were told "You can't open
// this workspace".
describe('a link to one artifact', () => {
  beforeEach(() => {
    listWorkspacesMock.mockReset();
    listWorkspacesMock.mockResolvedValue([]);
    toastErrorMock.mockReset();
    getArtifactMock.mockReset();
    prefs.current = {};
    localStorage.clear();
  });

  it('opens it in its own window when it can be read', async () => {
    const { onLinkedArtifact } = await import('../../../utils/linkedArtifact');
    const opened = vi.fn();
    const off = onLinkedArtifact(opened);
    listWorkspacesMock.mockResolvedValue([{ id: 'inbox-1', name: 'Inbox' }]);
    getArtifactMock.mockResolvedValue({ id: 'y-1', context: JSON.stringify({ title: 'Y' }) });
    render(<MemoryRouter initialEntries={['/y-1']}><Routes><Route path="/:artifactId?" element={<WorkspacesProvider><div /></WorkspacesProvider>} /></Routes></MemoryRouter>);
    await waitFor(() => expect(opened).toHaveBeenCalledWith(expect.objectContaining({ id: 'y-1' })));
    expect(toastErrorMock).not.toHaveBeenCalled();
    off();
  });

  it('is refused, as a workspace link is, when it cannot be read', async () => {
    listWorkspacesMock.mockResolvedValue([{ id: 'inbox-1', name: 'Inbox' }]);
    getArtifactMock.mockRejectedValue(Object.assign(new Error('404'), { response: { status: 404 } }));
    render(<MemoryRouter initialEntries={['/y-2']}><Routes><Route path="/:artifactId?" element={<WorkspacesProvider><div /></WorkspacesProvider>} /></Routes></MemoryRouter>);
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith(
      "You can't open this workspace", expect.anything()));
  });
});

// Option A for BUG-119: the list is Mantle's; Crystal's marks, which name the Inbox, are laid over
// it when they come back. Until then nothing acts on a missing Inbox, and the selection waits for
// them at most MARKS_WAIT_MS (1500 ms).
describe('WorkspacesProvider and the marks', () => {
  beforeEach(() => {
    listWorkspacesMock.mockReset();
    access.handlers.clear();
    prefs.current = {};
    prefs.update = () => {};
    localStorage.clear();
  });

  const list = [
    { id: 'ws-a', name: 'Plans', created_by: 'user-1' },
    { id: 'ws-inbox', name: 'Inbox', created_by: 'user-1' },
    { id: 'ws-shared', name: "A's notes", created_by: 'user-2' },
  ];

  function Probe() {
    const { workspaces, activeWorkspaceId, inboxPending } = useWorkspaces();
    return (
      <>
        <div data-testid="names">{workspaces.map((w) => w.name).join('|')}</div>
        <div data-testid="active">{activeWorkspaceId ?? ''}</div>
        <div data-testid="pending">{String(inboxPending)}</div>
      </>
    );
  }
  const renderProbe = () => render(<MemoryRouter><WorkspacesProvider><Probe /></WorkspacesProvider></MemoryRouter>);

  it('lists the names while the marks stall, and with no last tab selects the first at the cap', async () => {
    listWorkspacesMock.mockResolvedValue(list);
    workspaceMarksMock.mockReturnValue(new Promise(() => {}));
    const started = Date.now();
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('names')).toHaveTextContent("Plans|Inbox|A's notes"));
    expect(screen.getByTestId('pending')).toHaveTextContent('true');
    await new Promise((r) => setTimeout(r, 1000));
    expect(screen.getByTestId('active')).toHaveTextContent('');
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-a'), { timeout: 1000 });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(screen.getByTestId('pending')).toHaveTextContent('true');
  }, 6000);

  it('lists the names when the marks are refused, and never names an Inbox', async () => {
    listWorkspacesMock.mockResolvedValue(list);
    workspaceMarksMock.mockRejectedValue(new Error('403'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('names')).toHaveTextContent("Plans|Inbox|A's notes"));
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-a'));
    expect(screen.getByTestId('pending')).toHaveTextContent('true');
    warn.mockRestore();
  });

  it('selects the Inbox the marks name when they come back within the wait', async () => {
    listWorkspacesMock.mockResolvedValue(list);
    workspaceMarksMock.mockReturnValue(new Promise((r) => setTimeout(() => r({ 'ws-inbox': { inbox: true } }), 300)));
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('active')).toHaveTextContent('ws-inbox'));
    expect(screen.getByTestId('pending')).toHaveTextContent('false');
    expect(screen.getByTestId('names')).toHaveTextContent("Plans|Inbox|A's notes");
  });

  it('asks for the marks once at a time however often the list is read again', async () => {
    listWorkspacesMock.mockResolvedValue(list);
    let answer: (v: unknown) => void = () => {};
    workspaceMarksMock.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    renderProbe();
    await waitFor(() => expect(access.handlers.size).toBe(1));
    await waitFor(() => expect(workspaceMarksMock).toHaveBeenCalledTimes(1));
    // Three changes at once are one read of the list (B-7099).
    for (let i = 0; i < 3; i++) access.handlers.forEach((h) => h('ws-shared'));
    await waitFor(() => expect(listWorkspacesMock).toHaveBeenCalledTimes(2));
    access.handlers.forEach((h) => h('ws-shared'));
    await waitFor(() => expect(listWorkspacesMock).toHaveBeenCalledTimes(3), { timeout: 3000 });
    expect(workspaceMarksMock).toHaveBeenCalledTimes(1);
    await act(async () => { answer({ 'ws-inbox': { inbox: true } }); });
    await waitFor(() => expect(workspaceMarksMock).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(workspaceMarksMock).toHaveBeenCalledTimes(2);
  });
});
