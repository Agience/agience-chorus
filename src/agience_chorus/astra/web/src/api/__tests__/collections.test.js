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

import { get, getList, post, postList, patch, del, put } from '../api';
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

describe('api/collections', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.removeItem('access_token');
  });

  // Collections CRUD
  it('listCollections filters /artifacts/visible by collection content_type', async () => {
    getList.mockResolvedValueOnce([{ id: 'c1', name: 'Collection' }]);
    const res = await listCollections();
    expect(getList).toHaveBeenCalledWith('/artifacts/visible?content_type=application%2Fvnd.agience.collection%2Bjson');
    expect(res).toEqual([{ id: 'c1', name: 'Collection' }]);
  });

  it('listCollections lays the marks Crystal declares over the listing by id', async () => {
    getList.mockResolvedValueOnce([{ id: 'c1', name: 'Notes' }, { id: 'c2', name: 'Notes' }]);
    get.mockResolvedValueOnce({ marks: { c1: { name_shared: true, place_yours: true }, c2: { name_shared: true } } });
    const res = await listCollections();
    expect(get).toHaveBeenCalledWith('/marks?content_type=application%2Fvnd.agience.collection%2Bjson');
    expect(res).toEqual([{ id: 'c1', name: 'Notes', name_shared: true, place_yours: true },
      { id: 'c2', name: 'Notes', name_shared: true }]);
  });

  it('listCollections("create") requests only assignable collections via &action=create', async () => {
    getList.mockResolvedValueOnce([{ id: 'c1', name: 'Mine' }]);
    await listCollections('create');
    expect(getList).toHaveBeenCalledWith('/artifacts/visible?content_type=application%2Fvnd.agience.collection%2Bjson&action=create');
  });

  it('createCollection has Crystal name it, then makes it at /artifacts', async () => {
    const body = {
      name: 'New', description: 'D', content_type: 'application/vnd.agience.collection+json',
      context: JSON.stringify({ content_type: 'application/vnd.agience.collection+json', title: 'New' }),
    };
    post.mockResolvedValueOnce(body).mockResolvedValueOnce({ id: 'c-new', name: 'New', description: 'D' });
    const res = await createCollection({ name: 'New', description: 'D' });
    expect(post).toHaveBeenNthCalledWith(1, '/types/name', body);
    expect(post).toHaveBeenNthCalledWith(2, '/artifacts', { ...body, create_key: expect.any(String) });
    expect(res.id).toBe('c-new');
  });

  it('getCollection calls GET /artifacts/:id', async () => {
    get.mockResolvedValueOnce({ id: 'c1', name: 'Test' });
    const res = await getCollection('c1');
    expect(get).toHaveBeenCalledWith('/artifacts/c1');
    expect(res.id).toBe('c1');
  });

  it('getCollection accepts a grant key argument but does not use it', async () => {
    get.mockResolvedValueOnce({ id: 'c1', name: 'Test' });
    await getCollection('c1', 'k-abc');
    expect(get).toHaveBeenCalledWith('/artifacts/c1');
  });

  it('updateCollection renames through PATCH /artifacts/:id, title and name together', async () => {
    get.mockResolvedValueOnce({ id: 'c1', name: 'Old', context: { title: 'Old', tags: ['t'] } });
    patch.mockResolvedValueOnce({ id: 'c1', name: 'Updated', context: { title: 'Updated', tags: ['t'] } });
    const res = await updateCollection('c1', { name: 'Updated' });
    expect(patch).toHaveBeenCalledWith('/artifacts/c1', {
      name: 'Updated', context: JSON.stringify({ title: 'Updated', tags: ['t'] }),
    });
    expect(res.name).toBe('Updated');
  });

  // 2026-10-23, a tester: a collection made as a card has a title and no name, and the picker
  // showed it blank.
  it('a listed collection keeps the name Mantle answers', async () => {
    getList.mockResolvedValueOnce([{ id: 'c2', name: 'REG-COL', context: { title: 'REG-COL' } }]);
    const [c] = await listCollections('create');
    expect(c.name).toBe('REG-COL');
  });

  it('deleteCollection calls DELETE /artifacts/:id', async () => {
    del.mockResolvedValueOnce(undefined);
    await deleteCollection('c1');
    expect(del).toHaveBeenCalledWith('/artifacts/c1');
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
  it('listCollectionArtifacts calls GET /artifacts/{id}/children', async () => {
    getList.mockResolvedValueOnce([{ id: 'v1', root_id: 'r1' }]);
    const res = await listCollectionArtifacts('c1');
    expect(getList).toHaveBeenCalledWith('/artifacts/c1/children');
    expect(res).toEqual([{ id: 'v1', root_id: 'r1' }]);
  });

  it('getCollectionArtifact calls GET /artifacts/:rootId', async () => {
    get.mockResolvedValueOnce({ id: 'v1', root_id: 'r1', content: 'test' });
    const res = await getCollectionArtifact('c1', 'r1');
    expect(get).toHaveBeenCalledWith('/artifacts/r1');
    expect(res.root_id).toBe('r1');
  });

  it('getCollectionArtifactContentUrl calls GET /artifacts/:rootId/content-url', async () => {
    get.mockResolvedValueOnce({ url: 'https://cdn.example/file.pdf', expires_in: 300 });
    const res = await getCollectionArtifactContentUrl('c1', 'r1');
    expect(get).toHaveBeenCalledWith('/artifacts/r1/content-url');
    expect(res.url).toBe('https://cdn.example/file.pdf');
  });

  // ⛑ Audit M2 + M4, 2026-08-26: the container moved into the PATH and the verb became
  // DELETE, together. `DELETE` alone would have meant `DELETE` with a request body, which HTTP
  // gives no defined semantics and intermediaries may drop -- worse than the POST it replaced.
  it('removeArtifactFromCollection calls DELETE /artifacts/:containerId/children/:rootId', async () => {
    del.mockResolvedValueOnce(undefined);
    await removeArtifactFromCollection('c1', 'r1');
    expect(del).toHaveBeenCalledWith('/artifacts/c1/children/r1');
  });

  // Batch fetch
  it('getCollectionArtifactsBatchGlobal POSTs to /artifacts/batch (no collection scoping)', async () => {
    // ⛑ `postList` since 2026-08-26. This used to call `post` directly and read
    // `res.artifacts` -- a key retired when `/artifacts/batch` moved to the
    // `{ items, total, has_more }` page shape, so the read returned `undefined` and `?? []` made
    // this search silently find nothing. `postList` owns the unwrapping.
    postList.mockResolvedValueOnce([{ id: 'v3', root_id: 'r3', content: 'C' }]);
    const res = await getCollectionArtifactsBatchGlobal(['r3']);
    // `include_archived`: a search of the archived segment returns archived ids.
    expect(postList).toHaveBeenCalledWith('/artifacts/batch', { artifact_ids: ['r3'], include_archived: true });
    expect(res[0].root_id).toBe('r3');
  });

  it('getCollectionArtifactsBatchGlobal returns empty array on empty artifacts key', async () => {
    postList.mockResolvedValueOnce([]);
    const res = await getCollectionArtifactsBatchGlobal(['r99']);
    expect(res).toEqual([]);
  });
});
