// An archive is kept on the core: an update to state `archived` archives the node and one to `live`
// puts it back, so an archived artifact leaves its workspace and is counted under Archived after a
// reload, and is never purged. Only Delete goes to Trash, which purges after 30 days.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: Array<{ method: string; url: string; body?: unknown }> = [];
const NODE = { id: 'n1', content_type: 'text/markdown', created_at: 1, updated_at: 2, version: 'v2',
  context: { title: 'Plan' }, content: 'body' };

vi.mock('axios', () => {
  const instance = {
    get: vi.fn(async (url: string) => { calls.push({ method: 'get', url }); return { data: NODE, headers: {} }; }),
    post: vi.fn(async (url: string, body?: unknown) => {
      calls.push({ method: 'post', url, body });
      return { data: url.endsWith('/archive') ? { ...NODE, state: 'archived' } : NODE, headers: {} };
    }),
    put: vi.fn(async (url: string, body?: unknown) => { calls.push({ method: 'put', url, body }); return { data: NODE, headers: {} }; }),
    delete: vi.fn(),
    patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
    defaults: { headers: { common: {} } },
  };
  return { default: { create: () => instance, ...instance }, create: () => instance };
});

import { updateArtifact, updateArtifactAtVersion } from '../artifacts';

describe('an archive kept on the core', () => {
  beforeEach(() => { calls.length = 0; });

  it('archives the node, and writes nothing else', async () => {
    await updateArtifact('n1', { state: 'archived' });
    expect(calls).toEqual([{ method: 'post', url: '/core/nodes/n1/archive', body: undefined }]);
  });

  it('puts it back when it goes live again', async () => {
    await updateArtifact('n1', { state: 'live' });
    expect(calls).toEqual([{ method: 'post', url: '/core/nodes/n1/unarchive', body: undefined }]);
  });

  it('writes a title before it archives, when both are asked', async () => {
    const at = await updateArtifactAtVersion('n1', { state: 'archived', name: 'Old plan' }, '"v1"');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'get /core/nodes/n1', 'put /core/nodes/n1', 'post /core/nodes/n1/archive']);
    expect(calls[1].body).toEqual({ context: { title: 'Old plan' }, content: null });
    expect(at.etag).toBe('"v2"');
  });

  it('sends a delete to Trash, which alone purges', async () => {
    const { trashArtifact } = await import('../artifacts');
    await trashArtifact('n1');
    expect(calls).toEqual([{ method: 'post', url: '/core/nodes/n1/trash', body: undefined }]);
  });

  it('leaves an ordinary write as it was', async () => {
    await updateArtifact('n1', { content: 'new body' });
    expect(calls).toEqual([{ method: 'put', url: '/core/nodes/n1', body: { context: null, content: 'new body' } }]);
  });
});
