import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api', () => {
  return {
    get: vi.fn(),
    getList: vi.fn(),
    post: vi.fn(),
    postList: vi.fn(),
    patch: vi.fn(),
    del: vi.fn(),
    put: vi.fn(),
  };
});

import { get, getList, post, patch, del, put } from '../api';
import {
  listCollections,
  createCollection,
  getCollection,
  updateCollection,
  deleteCollection,
  createGrant,
  listGrants,
  getGrant,
  updateGrant,
  deleteGrant,
  listCollectionArtifacts,
  getCollectionArtifact,
  getCollectionArtifactContentUrl,
  removeArtifactFromCollection,
  getCollectionArtifactsBatchGlobal,
} from '../collections';

const COLLECTION = 'application/vnd.agience.collection+json';

/** A node as /core answers it. */
const node = (id, context = {}, extra = {}) => ({
  id, content_type: COLLECTION, created_at: 1, updated_at: 2, context, ...extra,
});

/** Answer each `get` by its URL: the listing from /core, the marks from Crystal. */
function answerGets(byUrl) {
  get.mockImplementation(async (url) => {
    for (const [prefix, body] of Object.entries(byUrl)) if (url.startsWith(prefix)) return body;
    return {};
  });
}

describe('api/collections', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.removeItem('access_token');
  });

  // Collections CRUD
  it('listCollections filters /core/visible by collection content_type', async () => {
    answerGets({ '/core/visible': { items: [node('c1', { title: 'Collection' })] } });
    const res = await listCollections();
    expect(get).toHaveBeenCalledWith('/core/visible?content_type=application%2Fvnd.agience.collection%2Bjson&action=read');
    expect(res.map((c) => [c.id, c.name])).toEqual([['c1', 'Collection']]);
  });

  it('listCollections lays the marks Crystal declares over the listing by id', async () => {
    answerGets({
      '/core/visible': { items: [node('c1', { title: 'Notes' }), node('c2', { title: 'Notes' })] },
      '/marks': { marks: { c1: { name_shared: true, place_yours: true }, c2: { name_shared: true } } },
    });
    const res = await listCollections();
    expect(get).toHaveBeenCalledWith('/marks?content_type=application%2Fvnd.agience.collection%2Bjson');
    expect(res[0]).toMatchObject({ id: 'c1', name: 'Notes', name_shared: true, place_yours: true });
    expect(res[1]).toMatchObject({ id: 'c2', name: 'Notes', name_shared: true });
    expect(res[1].place_yours).toBeUndefined();
  });

  it('listCollections("create") requests only assignable collections via action=create', async () => {
    answerGets({ '/core/visible': { items: [node('c1', { title: 'Mine' })] } });
    await listCollections('create');
    expect(get).toHaveBeenCalledWith('/core/visible?content_type=application%2Fvnd.agience.collection%2Bjson&action=create');
  });

  it('createCollection has Crystal name it, then makes it at /core/nodes', async () => {
    const body = {
      name: 'New', description: 'D', content_type: COLLECTION,
      context: JSON.stringify({ content_type: COLLECTION, title: 'New' }),
    };
    post.mockResolvedValueOnce(body).mockResolvedValueOnce(node('c-new', { title: 'New', description: 'D' }));
    const res = await createCollection({ name: 'New', description: 'D' });
    expect(post).toHaveBeenNthCalledWith(1, '/types/name', body);
    expect(post).toHaveBeenNthCalledWith(2, '/core/nodes', {
      parent: null, content_type: COLLECTION, context: { content_type: COLLECTION, title: 'New' }, content: null,
    });
    expect(res).toMatchObject({ id: 'c-new', name: 'New', description: 'D' });
  });

  it('getCollection reads /core/nodes/:id', async () => {
    get.mockResolvedValueOnce(node('c1', { title: 'Test' }));
    const res = await getCollection('c1');
    expect(get).toHaveBeenCalledWith('/core/nodes/c1');
    expect(res).toMatchObject({ id: 'c1', name: 'Test' });
  });

  it('getCollection accepts a grant key argument but does not use it', async () => {
    get.mockResolvedValueOnce(node('c1', { title: 'Test' }));
    await getCollection('c1', 'k-abc');
    expect(get).toHaveBeenCalledWith('/core/nodes/c1');
  });

  it('updateCollection renames through PUT /core/nodes/:id, keeping the rest of the context', async () => {
    get.mockResolvedValueOnce(node('c1', { title: 'Old', tags: ['t'] }));
    put.mockResolvedValueOnce(node('c1', { title: 'Updated', tags: ['t'] }));
    const res = await updateCollection('c1', { name: 'Updated' });
    expect(put).toHaveBeenCalledWith('/core/nodes/c1', { context: { title: 'Updated', tags: ['t'] }, content: null });
    expect(res.name).toBe('Updated');
  });

  // 2026-10-23, a tester: a collection made as a card has a title and no name, and the picker
  // showed it blank.
  it('a listed collection keeps the name Mantle answers', async () => {
    answerGets({ '/core/visible': { items: [node('c2', { title: 'REG-COL' })] } });
    const [c] = await listCollections('create');
    expect(c.name).toBe('REG-COL');
  });

  it('deleteCollection calls DELETE /core/nodes/:id', async () => {
    del.mockResolvedValueOnce(undefined);
    await deleteCollection('c1');
    expect(del).toHaveBeenCalledWith('/core/nodes/c1');
  });

  // Grants CRUD
  // A direct grant, to a person or an artifact, is made at Mantle on the person's proof
  // (`grantsAreMadeAtMantleOnTheProof.test.ts`); Origin only proves the prepared entry.
  it('a grant to an artifact is made at Mantle, Origin proving it', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ proof: 'p', expires_in: 60 }),
                                                     { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    post.mockResolvedValueOnce({ grant_id: 'g-1', entry: { grant_id: 'g-1' } })
      .mockResolvedValueOnce({ id: 'g-1' });
    await createGrant('c1', { grantee_type: 'artifact', grantee_id: 'a-1', can_invoke: true });
    expect(post.mock.calls.map((c) => c[0])).toEqual(['/grants/prepare', '/grants']);
    expect(post.mock.calls[0][1]).toMatchObject({ grantee_type: 'artifact', can_invoke: true });
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/grant-proof$/);
    vi.unstubAllGlobals();
  });

  it('listGrants reads Origin\'s own record where Mantle lists nothing to the caller (B-5087)', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ grants: [
      { grant_id: 's1', grantee_id: 'u-1', grantee_type: 'user', actions: ['read'] }] }),
      { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    get.mockRejectedValueOnce(new Error('403'));
    const res = await listGrants('c1');
    expect(get).toHaveBeenCalledWith('/grants?resource_id=c1');
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/auth\/me\/authority\/grants\?resource_id=c1$/);
    expect(res.map((g) => g.id)).toEqual(['s1']);
    vi.unstubAllGlobals();
  });

  it('getGrant calls GET /grants/:id', async () => {
    get.mockResolvedValueOnce({ id: 's1', name: 'Grant' });
    const res = await getGrant('s1');
    expect(get).toHaveBeenCalledWith('/grants/s1');
    expect(res.id).toBe('s1');
  });

  it('updateGrant and deleteGrant refuse a row Mantle listed and send nothing (round 13)', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const prior = { id: 's1', resource_id: 'c1', grantee_type: 'user', grantee_id: 'u-1', can_read: true };
    await expect(updateGrant(prior, { can_update: true })).rejects.toThrow(/Origin/);
    await expect(deleteGrant(prior)).rejects.toThrow(/Origin/);
    expect(patch).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  // Collection artifacts
  it('listCollectionArtifacts lists the members on the core', async () => {
    get.mockResolvedValueOnce({ items: [node('v1')], next: null });
    const res = await listCollectionArtifacts('c1');
    expect(get).toHaveBeenCalledWith('/core/nodes/c1/children', { params: { after: '', limit: expect.any(Number) } });
    expect(res.map((a) => a.id)).toEqual(['v1']);
  });

  it('getCollectionArtifact reads /core/nodes/:rootId', async () => {
    get.mockResolvedValueOnce(node('r1', {}, { content: 'test' }));
    const res = await getCollectionArtifact('c1', 'r1');
    expect(get).toHaveBeenCalledWith('/core/nodes/r1');
    expect(res).toMatchObject({ root_id: 'r1', content: 'test' });
  });

  it('getCollectionArtifactContentUrl calls GET /core/nodes/:rootId/content-url', async () => {
    get.mockResolvedValueOnce({ url: 'https://cdn.example/file.pdf', expires_in: 300 });
    const res = await getCollectionArtifactContentUrl('c1', 'r1');
    expect(get).toHaveBeenCalledWith('/core/nodes/r1/content-url');
    expect(res.url).toBe('https://cdn.example/file.pdf');
  });

  // Both ids are in the path, so the DELETE carries no body.
  it('removeArtifactFromCollection calls DELETE /core/nodes/:containerId/children/:rootId', async () => {
    del.mockResolvedValueOnce({ id: 'r1', removed: true, container_id: 'c1', archived: false });
    await removeArtifactFromCollection('c1', 'r1');
    expect(del).toHaveBeenCalledWith('/core/nodes/c1/children/r1');
  });

  // Batch fetch
  it('getCollectionArtifactsBatchGlobal POSTs the ids to /core/batch (no collection scoping)', async () => {
    post.mockResolvedValueOnce({ items: [node('r3', {}, { content: 'C' })] });
    const res = await getCollectionArtifactsBatchGlobal(['r3']);
    expect(post).toHaveBeenCalledWith('/core/batch', { ids: ['r3'] });
    expect(res[0]).toMatchObject({ root_id: 'r3', content: 'C' });
  });

  it('getCollectionArtifactsBatchGlobal answers an empty list when the core finds none', async () => {
    post.mockResolvedValueOnce({ items: [] });
    const res = await getCollectionArtifactsBatchGlobal(['r99']);
    expect(res).toEqual([]);
  });
});
