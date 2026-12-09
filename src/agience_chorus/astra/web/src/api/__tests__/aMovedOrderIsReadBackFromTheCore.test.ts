// A workspace's member order lives on the core: a move, a drop before a member and a create
// before a member are sent there, and the next listing reads the order back, with the order
// version the next move names. A move at an order another move changed is refused.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const box: string[] = [];
let version = 0;
const node = (id: string) => ({ id, content_type: 'text/markdown', created_at: 1, updated_at: 1, context: { title: id } });
const sent: Array<{ method: string; url: string; body?: unknown }> = [];

function placeBefore(ids: string[], before?: string) {
  for (const id of ids) { const at = box.indexOf(id); if (at >= 0) box.splice(at, 1); }
  const at = before ? box.indexOf(before) : box.length;
  box.splice(at, 0, ...ids);
}

vi.mock('axios', () => {
  const instance = {
    get: vi.fn(async (url: string) => {
      sent.push({ method: 'get', url });
      return { data: { items: box.map(node), next: null, order_version: version }, headers: {} };
    }),
    post: vi.fn(async (url: string, body: Record<string, unknown>) => {
      sent.push({ method: 'post', url, body });
      if (url === '/types/name') return { data: body, headers: {} };
      if (url === '/core/nodes') {
        placeBefore([`made-${box.length}`], body.before as string | undefined);
        return { data: node(`made-${box.length - 1}`), headers: {} };
      }
      placeBefore([body.node as string], body.before as string | undefined);
      return { data: node(body.node as string), headers: {} };
    }),
    put: vi.fn(async (url: string, body: { ids: string[]; before?: string; order_version?: number }) => {
      sent.push({ method: 'put', url, body });
      if (body.order_version !== undefined && body.order_version !== version) {
        throw Object.assign(new Error('412'), { response: { status: 412, headers: {}, data: { detail: { current: version } } } });
      }
      placeBefore(body.ids, body.before);
      version += 1;
      return { data: { id: 'ws', order_version: version }, headers: {} };
    }),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
    defaults: { headers: { common: {} } },
  };
  return { default: { create: () => instance, ...instance }, create: () => instance };
});

import { listWorkspaceArtifacts, moveWorkspaceArtifacts } from '../workspaces';
import { addToContainer, createArtifact, namedCreate } from '../artifacts';

const ids = async () => (await listWorkspaceArtifacts('ws')).items.map((a) => String(a.id));

describe('a workspace order on the core', () => {
  beforeEach(() => {
    box.splice(0, box.length, 'a', 'b', 'c');
    version = 0;
    sent.length = 0;
  });

  it('reads a move back, with the version the next move names', async () => {
    const moved = await moveWorkspaceArtifacts('ws', ['c'], 'a', 0);
    expect(sent[sent.length - 1]).toEqual({ method: 'put', url: '/core/nodes/ws/children/order',
                                  body: { ids: ['c'], before: 'a', order_version: 0 } });
    expect(moved.version).toBe(1);
    expect(await ids()).toEqual(['c', 'a', 'b']);
    expect((await listWorkspaceArtifacts('ws')).order_version).toBe(1);
  });

  it('reads back a drop and a create that land before a member', async () => {
    await addToContainer('ws', 'x', 'b');
    await createArtifact('ws', '{"title":"new"}');
    expect(await ids()).toEqual(['a', 'x', 'b', 'c', 'made-4']);
    const named = { container_id: 'ws', context: '{}', before_id: 'a' };
    await namedCreate(named);
    expect(sent.find((s) => s.url === '/core/nodes' && (s.body as { before?: string }).before === 'a')).toBeTruthy();
    expect((await ids())[0]).toBe('made-5');
  });

  it('is refused at an order another move changed, and nothing moves', async () => {
    await moveWorkspaceArtifacts('ws', ['b'], null, 0);
    await expect(moveWorkspaceArtifacts('ws', ['a'], 'c', 0)).rejects.toBeTruthy();
    expect(await ids()).toEqual(['a', 'c', 'b']);
  });
});
