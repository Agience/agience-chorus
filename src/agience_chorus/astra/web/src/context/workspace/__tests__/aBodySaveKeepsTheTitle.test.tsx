// A body save keeps the artifact's title on the page (B-6217), and its authorship record (FR-044): the
// text and the record Astra works out for it are the person's own one write to the core.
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
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../../workspaces/WorkspacesContext', () => ({
  useWorkspaces: () => ({ activeWorkspace: { id: 'ws-1', name: 'Calls' } }),
}));
const proxyToolCall = vi.fn();
vi.mock('../../../api/mcp', () => ({ proxyToolCall: (...args: unknown[]) => proxyToolCall(...args) }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));

import { listWorkspaceArtifacts } from '../../../api/workspaces';
import { updateArtifactAtVersion } from '../../../api/artifacts';

type Ws = ReturnType<typeof useWorkspace>;

describe('a body save', () => {
  let ws: Ws;
  function Probe() { ws = useWorkspace(); return null; }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listWorkspaceArtifacts).mockResolvedValue({ items: [{
      id: 'n1', state: 'live', content: '',
      context: JSON.stringify({ title: 'Title check', content_type: 'text/markdown' }),
    }] } as never);
    vi.mocked(updateArtifactAtVersion).mockResolvedValue({ artifact: { id: 'n1' }, etag: '"e3"' } as never);
  });

  it("is the person's own write of the text, and keeps the title", async () => {
    proxyToolCall.mockRejectedValue(new Error('astra is down'));
    render(<WorkspaceProvider><Probe /></WorkspaceProvider>);
    await waitFor(() => expect(ws.artifacts).toHaveLength(1));

    await act(async () => { await ws.writeDocument('n1', 'Body text', '[]'); });

    expect(vi.mocked(updateArtifactAtVersion).mock.calls[0].slice(0, 2)).toEqual(['n1', { content: 'Body text' }]);
    expect(ws.artifacts[0].content).toBe('Body text');
    expect(JSON.parse(String(ws.artifacts[0].context)).title).toBe('Title check');
  });

  it('writes the text and its authorship record together, in one write', async () => {
    const authorship = { record: { origins: [{ kind: 'typed' }], spans: [[0, 9, 0]] }, text_hash: 'h2' };
    proxyToolCall.mockResolvedValue({ content: [{ type: 'text', text: JSON.stringify({ status: 'ok', authorship }) }] });
    render(<WorkspaceProvider><Probe /></WorkspaceProvider>);
    await waitFor(() => expect(ws.artifacts).toHaveLength(1));

    let stored: string | null = null;
    await act(async () => { stored = await ws.writeDocument('n1', 'Body text', '[[0, 4, {"app": "clipboard"}]]'); });

    expect(proxyToolCall).toHaveBeenCalledWith('record_write', {
      before: '', after: 'Body text', pastes: '[[0, 4, {"app": "clipboard"}]]', authorship: '' }, 'astra');
    expect(vi.mocked(updateArtifactAtVersion)).toHaveBeenCalledTimes(1);
    const [id, sent] = vi.mocked(updateArtifactAtVersion).mock.calls[0] as unknown as [string, { content: string; context: string }];
    expect(id).toBe('n1');
    expect(sent.content).toBe('Body text');
    expect(JSON.parse(sent.context)).toEqual({ title: 'Title check', content_type: 'text/markdown', authorship });
    expect(JSON.parse(String(stored)).authorship).toEqual(authorship);
  });
});
