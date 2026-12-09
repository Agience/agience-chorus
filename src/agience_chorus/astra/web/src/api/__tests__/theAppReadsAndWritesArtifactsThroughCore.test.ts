// The app reads, lists, searches, creates and updates artifacts through Mantle's /core, in the
// shapes it reads from /artifacts.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: Array<{ method: string; url: string; params?: Record<string, unknown>; body?: unknown }> = [];
const NODE = {
  id: 'n1', content_type: 'text/markdown', created_at: 1, updated_at: 2,
  context: { title: 'Plan', description: 'd' }, content: 'body', allowed_actions: ['read', 'update'],
};

vi.mock('axios', () => {
  const answer = (url: string, method = 'get') => {
    if (url.endsWith('/children') && method === 'post') return NODE;
    if (url.endsWith('/children')) {
      return calls.filter((c) => c.url === url).length === 1
        ? { items: [NODE], next: 'n1' } : { items: [{ ...NODE, id: 'n2' }], next: null };
    }
    if (url.startsWith('/core/visible') || url === '/core/batch') return { items: [NODE] };
    if (url === '/core/memberships') return { items: [], all: ['ws'], some: [], archived: [], failed: [] };
    if (url.endsWith('/links') && method === 'post') return { ...NODE, id: 'n9' };
    if (url.endsWith('/links')) return { items: [{ ...NODE, id: 'n9', relationship: 'numbered_by', direction: 'out' }] };
    if (url.endsWith('/trash') && url !== '/core/trash') return { ...NODE, state: 'archived' };
    if (url === '/core/search' || url === '/core/roots' || url === '/core/trash') return { items: [{ ...NODE, covers: 1 }] };
    if (url === '/core/nodes') return { ...NODE, issued: { token_hash: 'agk_n1.secret' } };
    if (url.startsWith('/core/')) return NODE;
    return url.endsWith('/children') || url.includes('visible') ? [] : { id: 'a', context: '{}', content: '' };
  };
  const instance = {
    get: vi.fn(async (url: string, config?: { params?: Record<string, unknown> }) => {
      calls.push({ method: 'get', url, params: config?.params });
      return { data: answer(url), headers: {} };
    }),
    post: vi.fn(async (url: string, body?: unknown) => {
      calls.push({ method: 'post', url, body });
      return { data: answer(url, 'post'), headers: {} };
    }),
    put: vi.fn(async (url: string, body?: unknown) => {
      calls.push({ method: 'put', url, body });
      return { data: answer(url), headers: {} };
    }),
    delete: vi.fn(async (url: string) => {
      calls.push({ method: 'delete', url });
      return { data: url.includes('/children/') ? { id: 'n1', removed: true, container_id: 'ws', archived: false }
        : { deleted: ['n1'] }, headers: {} };
    }),
    patch: vi.fn(async (url: string, body?: unknown) => {
      calls.push({ method: 'patch', url, body });
      return { data: answer(url), headers: {} };
    }),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
    defaults: { headers: { common: {} } },
  };
  return { default: { create: () => instance, ...instance }, create: () => instance };
});

import {
  addToContainer, deleteArtifact, getArtifact, getChildren, keyedCreate, linkArtifact, listArtifactLinks, listLinks, listTrash,
  removeArtifactLinks, searchArtifacts, trashArtifact, untrashArtifact, updateArtifact,
} from '../artifacts';
import {
  changeMemberships, deleteCollection, getCollection, getCollectionArtifact, getCollectionArtifactsBatchGlobal,
  listCollections, listPlaces, removeArtifactFromCollection, updateCollection,
} from '../collections';
import { getWorkspaceArtifactsBatchGlobal, listWorkspaces, removeWorkspaceArtifact, updateWorkspace } from '../workspaces';

const last = () => calls[calls.length - 1];

beforeEach(() => {
  calls.length = 0;
});

describe('artifacts through the core', () => {
  it('reads a node as an artifact, with its title, content and what the person may do', async () => {
    const a = await getArtifact('n1');
    expect(calls[0].url).toBe('/core/nodes/n1');
    expect(a).toMatchObject({ id: 'n1', root_id: 'n1', name: 'Plan', content: 'body', state: 'live',
      allowed_actions: ['read', 'update'] });
    expect(JSON.parse(a.context)).toEqual({ title: 'Plan', description: 'd' });
  });

  it('lists every member page after page', async () => {
    const items = await getChildren('box');
    expect(items.map((a) => a.id)).toEqual(['n1', 'n2']);
    expect(calls.map((c) => c.params?.after)).toEqual(['', 'n1']);
  });

  it('searches, lists the workspaces, creates and updates through /core', async () => {
    const found = await searchArtifacts('plan');
    expect(found.hits[0]).toMatchObject({ root_id: 'n1', score: 1 });
    expect((await listWorkspaces())[0].name).toBe('Plan');
    expect(calls.find((c) => c.url === '/core/roots')?.params).toMatchObject({ content_type: expect.any(String) });
    const made = await keyedCreate({ container_id: 'box', context: '{"title":"New"}', content: 'x' });
    expect(last()).toMatchObject({ method: 'post', url: '/core/nodes',
      body: { parent: 'box', context: { title: 'New' }, content: 'x' } });
    expect(made).toMatchObject({ issued: { token_hash: 'agk_n1.secret' } });   // shown once, by the caller
    await updateArtifact('n1', { content: 'y' });
    expect(last()).toMatchObject({ method: 'put', url: '/core/nodes/n1', body: { context: null, content: 'y' } });
  });

  it('puts a node in Trash, takes it back, lists Trash and deletes, all through the core', async () => {
    expect((await trashArtifact('n1')).state).toBe('archived');
    expect(last()).toMatchObject({ method: 'post', url: '/core/nodes/n1/trash' });
    await untrashArtifact('n1');
    expect(last()).toMatchObject({ method: 'post', url: '/core/nodes/n1/untrash' });
    expect((await listTrash())[0].id).toBe('n1');
    expect(last()).toMatchObject({ method: 'get', url: '/core/trash' });
    await deleteArtifact('n1');
    expect(last()).toMatchObject({ method: 'delete', url: '/core/nodes/n1' });
    await deleteCollection('n2');
    expect(last()).toMatchObject({ method: 'delete', url: '/core/nodes/n2' });
    expect(calls.some((c) => c.url.startsWith('/artifacts'))).toBe(false);
  });

  it('makes, lists and removes named links through the core', async () => {
    await linkArtifact('ws', 'n9', 'numbered_by');
    expect(last()).toMatchObject({ method: 'post', url: '/core/nodes/ws/links',
      body: { relationship: 'numbered_by', target: 'n9' } });
    expect(await listLinks('ws')).toEqual({ numbered_by: 'n9' });
    expect(last()).toMatchObject({ method: 'get', url: '/core/nodes/ws/links', params: { direction: 'out' } });
    expect((await listArtifactLinks('ws'))[0]).toMatchObject({ id: 'n9', relationship: 'numbered_by', direction: 'out' });
    await removeArtifactLinks('ws', 'numbered_by');
    expect(last()).toMatchObject({ method: 'delete', url: '/core/nodes/ws/links/numbered_by' });
    expect(calls.some((c) => c.url.startsWith('/artifacts'))).toBe(false);
  });

  it('files, unfiles and reads memberships through the core', async () => {
    await addToContainer('ws', 'n1');
    expect(last()).toMatchObject({ method: 'post', url: '/core/nodes/ws/children', body: { node: 'n1' } });
    expect(await removeArtifactFromCollection('ws', 'n1')).toMatchObject({ removed: true, archived: false });
    expect(last()).toMatchObject({ method: 'delete', url: '/core/nodes/ws/children/n1' });
    await removeWorkspaceArtifact('ws', 'n1');
    expect(last()).toMatchObject({ method: 'delete', url: '/core/nodes/ws/children/n1' });
    expect((await changeMemberships(['n1'], { held: ['ws'] })).all).toEqual(['ws']);
    expect(last()).toMatchObject({ method: 'post', url: '/core/memberships',
      body: { artifact_ids: ['n1'], held: ['ws'] } });
    expect(calls.some((c) => c.url.startsWith('/artifacts'))).toBe(false);
  });

  it('reads collections, pickers and batches through the core', async () => {
    expect((await getCollection('n1')).name).toBe('Plan');
    expect(last()).toMatchObject({ method: 'get', url: '/core/nodes/n1' });
    expect((await getCollectionArtifact('ws', 'n1')).name).toBe('Plan');
    await updateCollection('n1', { name: 'Renamed' } as never);
    expect(calls.filter((c) => c.method === 'get').map((c) => c.url)).toContain('/core/nodes/n1');
    expect((await listCollections('create')).map((c) => c.id)).toEqual(['n1']);
    expect(calls.find((c) => c.url.startsWith('/core/visible'))?.url).toContain('action=create');
    calls.length = 0;
    expect((await listPlaces()).map((c) => c.id)).toEqual(['n1']);
    const picker = calls.find((c) => c.url.startsWith('/core/visible'))!.url;
    expect(picker.match(/content_type=/g)).toHaveLength(2);
    expect((await getCollectionArtifactsBatchGlobal(['n1'])).map((a) => a.id)).toEqual(['n1']);
    expect(last()).toMatchObject({ method: 'post', url: '/core/batch', body: { ids: ['n1'] } });
    expect((await getWorkspaceArtifactsBatchGlobal(['n1'])).map((a) => a.id)).toEqual(['n1']);
    expect(last()).toMatchObject({ method: 'post', url: '/core/batch', body: { ids: ['n1'] } });
    expect(calls.some((c) => c.url.startsWith('/artifacts'))).toBe(false);
  });

  it('keeps a workspace rename as its title', async () => {
    await updateWorkspace('n1', { name: 'Renamed' } as never);
    expect(last()).toMatchObject({ method: 'put', url: '/core/nodes/n1',
      body: { context: { title: 'Renamed', description: 'd' } } });
  });
});
