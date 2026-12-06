// A body saved through Astra keeps the artifact's title on the page (B-6217).
//
// Astra writes the text alone: it reads as a narrowed delegation, which is not shown the person's
// sealed keys, so a context it wrote would erase the title in the store. It answers with the
// authorship record, which the page keeps in its own copy of the context and stores by the
// person's own write, title and all.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';
import { WorkspaceProvider } from '../WorkspaceProvider';
import { useWorkspace } from '../WorkspaceContext';

vi.mock('../../../api/workspaces', () => ({
  listWorkspaceArtifacts: vi.fn(),
  addArtifactToWorkspace: vi.fn(),
  updateWorkspaceArtifact: vi.fn(),
  removeWorkspaceArtifact: vi.fn(),
  deleteWorkspaceArtifact: vi.fn(),
  moveWorkspaceArtifacts: vi.fn(),
  subscribeWorkspaceEvents: vi.fn(() => () => {}),
}));
vi.mock('../../../api/artifacts', () => ({
  trashArtifact: vi.fn(), untrashArtifact: vi.fn(), addToContainer: vi.fn(),
  readArtifactVersion: vi.fn(), updateArtifactAtVersion: vi.fn(),
  ArtifactChangedError: class extends Error {},
}));
vi.mock('../../../api/mcp', () => ({ proxyToolCall: vi.fn() }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../../workspaces/WorkspacesContext', () => ({
  useWorkspaces: () => ({ activeWorkspace: { id: 'ws-1', name: 'Calls' } }),
}));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));

import { listWorkspaceArtifacts, updateWorkspaceArtifact } from '../../../api/workspaces';
import { updateArtifactAtVersion } from '../../../api/artifacts';
import { proxyToolCall } from '../../../api/mcp';

type Ws = ReturnType<typeof useWorkspace>;

describe('a body saved through Astra', () => {
  let ws: Ws;
  function Probe() { ws = useWorkspace(); return null; }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listWorkspaceArtifacts).mockResolvedValue({ items: [{
      id: 'n1', state: 'live', content: '',
      context: JSON.stringify({ title: 'Title check', content_type: 'text/markdown' }),
    }] } as never);
    const record = { origins: [{ kind: 'typed' }] };
    vi.mocked(proxyToolCall).mockResolvedValue({ content: [{ type: 'text', text: JSON.stringify({
      status: 'ok', etag: '"e2"', authorship: { record, text_hash: 'h' },
    }) }] } as never);
    vi.mocked(updateWorkspaceArtifact).mockResolvedValue({ id: 'n1' } as never);
    vi.mocked(updateArtifactAtVersion).mockResolvedValue({ artifact: { id: 'n1' }, etag: '"e3"' } as never);
  });

  it('keeps the title and stores the authorship record with it, as the person', async () => {
    render(<WorkspaceProvider><Probe /></WorkspaceProvider>);
    await waitFor(() => expect(ws.artifacts).toHaveLength(1));

    let stored: string | null = null;
    await act(async () => { stored = await ws.writeDocument('n1', 'Body text', '[]'); });

    const back = JSON.parse(stored!);
    expect(back.title).toBe('Title check');
    expect(back.authorship).toEqual({ record: { origins: [{ kind: 'typed' }] }, text_hash: 'h' });
    expect(updateWorkspaceArtifact).toHaveBeenCalledTimes(1);
    const [wsId, artId, sent] = vi.mocked(updateWorkspaceArtifact).mock.calls[0] as [string, string, { context: string }];
    expect([wsId, artId]).toEqual(['ws-1', 'n1']);
    expect(JSON.parse(sent.context)).toMatchObject({ title: 'Title check', authorship: { text_hash: 'h' } });
    const shown = JSON.parse(String(ws.artifacts[0].context));
    expect(shown.title).toBe('Title check');
    expect(shown.authorship.text_hash).toBe('h');
    expect(ws.artifacts[0].content).toBe('Body text');
  });

  it("stores the record at the version Astra's write moved to, and moves the page past it", async () => {
    render(<WorkspaceProvider><Probe /></WorkspaceProvider>);
    await waitFor(() => expect(ws.artifacts).toHaveLength(1));

    const version = { etag: '"e1"' };
    await act(async () => { await ws.writeDocument('n1', 'Body text', '[]', version); });

    expect(updateArtifactAtVersion).toHaveBeenCalledTimes(1);
    const [artId, sent, ifMatch] = vi.mocked(updateArtifactAtVersion).mock.calls[0] as [string, { context: string }, string];
    expect(artId).toBe('n1');
    expect(ifMatch).toBe('"e2"');
    expect(Object.keys(sent)).toEqual(['context']);
    expect(JSON.parse(sent.context).title).toBe('Title check');
    expect(version.etag).toBe('"e3"');
  });
});
