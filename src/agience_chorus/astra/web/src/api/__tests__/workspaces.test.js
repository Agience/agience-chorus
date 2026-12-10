import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api', () => {
  return {
    get: vi.fn(),
    getList: vi.fn(),
    LIST_PAGE: 500,
    post: vi.fn(),
    patch: vi.fn(),
    del: vi.fn(),
    put: vi.fn(),
  };
});

import { get, getList, post, patch, put } from '../api';
import {
  listWorkspaces,
  workspaceMarks,
  withWorkspaceMarks,
  createWorkspace,
  updateWorkspace,
  addArtifactToWorkspace,
  updateWorkspaceArtifact,
  listWorkspaceArtifacts,
  moveWorkspaceArtifacts,
  getArtifactContentUrl,
} from '../workspaces';

const WORKSPACE = 'application/vnd.agience.workspace+json';

/** A node as /core answers it. */
const node = (id, context = {}, extra = {}) => ({
  id, content_type: WORKSPACE, created_at: 1, updated_at: 2, context, ...extra,
});

describe('api/workspaces', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  // BUG-119: the list is Mantle's alone. It makes no Crystal call, so a slow or refusing Crystal
  // cannot hold back the tabs or blank their names.
  it('listWorkspaces reads Mantle only and makes no /types or /marks call', async () => {
    get.mockResolvedValueOnce({ items: [node('w1', { title: 'Inbox' })] });
    const res = await listWorkspaces();
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/core/roots', { params: { content_type: WORKSPACE } });
    expect(getList).not.toHaveBeenCalled();
    expect(res.map((w) => [w.id, w.name])).toEqual([['w1', 'Inbox']]);
  });

  it('a listed workspace keeps its name, own or shared with the caller', async () => {
    get.mockResolvedValueOnce({ items: [
      node('w1', { title: 'Inbox' }),
      node('w2', { title: 'Plans' }),
      node('w3', { title: "A's notes" }),
    ] });
    const res = await listWorkspaces();
    expect(res.map((w) => w.name)).toEqual(['Inbox', 'Plans', "A's notes"]);
  });

  it('workspaceMarks names the Inbox with its trimmed actions and adds the labels', async () => {
    getList.mockResolvedValueOnce([
      { id: 'w1', name: 'Inbox', inbox: true, allowed_actions: ['read', 'update'] },
      { id: 'w2', name: 'Notes', allowed_actions: ['read', 'update', 'trash', 'delete'] },
    ]);
    get.mockResolvedValueOnce({ marks: { w2: { label_at: 'day', label_n: 2 } } });
    const marks = await workspaceMarks();
    expect(getList).toHaveBeenCalledWith('/types/visible?content_type=application%2Fvnd.agience.workspace%2Bjson');
    expect(get).toHaveBeenCalledWith('/marks?content_type=application%2Fvnd.agience.workspace%2Bjson');
    expect(marks).toEqual({
      w1: { inbox: true, allowed_actions: ['read', 'update'] },
      w2: { label_at: 'day', label_n: 2 },
    });
  });

  it('workspaceMarks keeps the Inbox when /marks fails', async () => {
    getList.mockResolvedValueOnce([{ id: 'w1', inbox: true, allowed_actions: ['read'] }]);
    get.mockRejectedValueOnce(new Error('down'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await workspaceMarks()).toEqual({ w1: { inbox: true, allowed_actions: ['read'] } });
    warn.mockRestore();
  });

  it('workspaceMarks asks the second call only after the first, and one read at a time', async () => {
    let answer;
    getList.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    get.mockResolvedValue({ marks: {} });
    const a = workspaceMarks();
    const b = workspaceMarks();
    expect(a).toBe(b);
    expect(getList).toHaveBeenCalledTimes(1);
    expect(get).not.toHaveBeenCalled();
    answer([{ id: 'w1', inbox: true }]);
    await a;
    expect(get).toHaveBeenCalledTimes(1);
    getList.mockResolvedValueOnce([]);
    await workspaceMarks();
    expect(getList).toHaveBeenCalledTimes(2);
  });

  it('withWorkspaceMarks adds fields by id and never drops or reorders a row', () => {
    const list = [{ id: 'w2', name: 'B' }, { id: 'w1', name: 'A', allowed_actions: ['read', 'trash'] }];
    const out = withWorkspaceMarks(list, {
      w1: { inbox: true, allowed_actions: ['read'] }, w9: { inbox: true }, w2: { label_at: undefined },
    });
    expect(out).toEqual([{ id: 'w2', name: 'B' }, { id: 'w1', name: 'A', inbox: true, allowed_actions: ['read'] }]);
  });

  it('a workspace and what it holds are changed through PUT /core/nodes/:id', async () => {
    get.mockResolvedValueOnce(node('w1', { title: 'Old', description: 'd' }));
    put.mockImplementation(async (url) => node(url.split('/').pop()));
    await updateWorkspace('w1', { name: 'Plans' });
    await updateWorkspaceArtifact('w1', 'a1', { context: '{}' });
    expect(put).toHaveBeenCalledWith('/core/nodes/w1', { context: { title: 'Plans', description: 'd' }, content: null });
    expect(put).toHaveBeenCalledWith('/core/nodes/a1', { context: {}, content: null });
    expect(patch).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('createWorkspace has Crystal name it, then makes it at /core/nodes', async () => {
    const body = {
      name: 'N', description: 'D', content_type: WORKSPACE,
      context: JSON.stringify({ content_type: WORKSPACE, title: 'N' }),
    };
    post.mockResolvedValueOnce(body).mockResolvedValueOnce(node('w-new', { title: 'N' }));
    const res = await createWorkspace({ name: 'N', description: 'D' });
    expect(post).toHaveBeenNthCalledWith(1, '/types/name', body);
    expect(post).toHaveBeenNthCalledWith(2, '/core/nodes', {
      parent: null, content_type: WORKSPACE, context: { content_type: WORKSPACE, title: 'N' }, content: null,
    });
    expect(res.id).toBe('w-new');
  });

  it('a create is named at Crystal, which writes nothing, and made at Mantle', async () => {
    const named = { container_id: 'w1', context: '{"content_type":"text/markdown","title":"Untitled Note"}', name: 'Untitled Note' };
    post.mockResolvedValueOnce(named).mockResolvedValueOnce(node('x'));
    await addArtifactToWorkspace('w1', { context: '{"content_type":"text/markdown"}' });
    expect(post).toHaveBeenNthCalledWith(1, '/types/name', { container_id: 'w1', context: '{"content_type":"text/markdown"}' });
    expect(post).toHaveBeenNthCalledWith(2, '/core/nodes', {
      parent: 'w1', content_type: 'text/markdown',
      context: { content_type: 'text/markdown', title: 'Untitled Note' }, content: null,
    });
  });

  it('listWorkspaceArtifacts reads every member from /core/nodes/:id/children as { items }', async () => {
    get.mockResolvedValueOnce({ items: [node('c1'), node('c2')], next: null });
    const res = await listWorkspaceArtifacts('w1');
    expect(get).toHaveBeenCalledWith('/core/nodes/w1/children', { params: { after: '', limit: 200 } });
    expect(res.items.map((a) => a.id)).toEqual(['c1', 'c2']);
  });

  it('moveWorkspaceArtifacts sends one move to the core and no order key', async () => {
    put.mockResolvedValueOnce({ order_version: 5 });
    const res = await moveWorkspaceArtifacts('w1', ['c'], 'a', 4);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith('/core/nodes/w1/children/order', { ids: ['c'], before: 'a', order_version: 4 });
    expect(res).toEqual({ ok: true, version: 5 });
  });

  it('moveWorkspaceArtifacts with no target moves it last', async () => {
    put.mockResolvedValueOnce({ order_version: 6 });
    await moveWorkspaceArtifacts('w1', ['a'], null);
    expect(put).toHaveBeenCalledWith('/core/nodes/w1/children/order', { ids: ['a'] });
  });

  it('getArtifactContentUrl calls GET /core/nodes/:id/content-url', async () => {
    get.mockResolvedValueOnce({ url: 'https://cdn', expires_in: 300 });
    const res = await getArtifactContentUrl('w1', 'c1');
    expect(get).toHaveBeenCalledWith('/core/nodes/c1/content-url');
    expect(res.expires_in).toBe(300);
  });

});
