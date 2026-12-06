// src/api/__tests__/artifacts.test.ts
// Tests for api/artifacts.ts — unified artifact and grant API
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api', () => ({
  default: { get: vi.fn(), patch: vi.fn() },
  get: vi.fn(),
  getList: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  isTimeout: (err: { code?: string; response?: unknown } | null) =>
    !!err && !err.response && (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT'),
}));

import api, { get, getList, post, patch, del } from '../api';
import {
  ArtifactChangedError,
  readArtifactVersion,
  updateArtifactAtVersion,
  createArtifact,
  getArtifact,
  updateArtifact,
  deleteArtifact,
  trashArtifact,
  listTrash,
  addToContainer,
  addItemToContainer,
  invokeArtifact,
  searchArtifacts,
  claimInvite,
  acceptGrant,
} from '../artifacts';

const mockGet = get as ReturnType<typeof vi.fn>;
const mockPost = post as ReturnType<typeof vi.fn>;
const mockPatch = patch as ReturnType<typeof vi.fn>;
const mockDel = del as ReturnType<typeof vi.fn>;
const mockGetList = getList as ReturnType<typeof vi.fn>;

describe('api/artifacts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('a save at a version', () => {
    const axiosGet = api.get as unknown as ReturnType<typeof vi.fn>;
    const axiosPatch = api.patch as unknown as ReturnType<typeof vi.fn>;

    it('reads the artifact with the ETag of the version read', async () => {
      axiosGet.mockResolvedValue({ data: { id: 'a1' }, headers: { etag: '"v1"' } });
      await expect(readArtifactVersion('a1')).resolves.toEqual({ artifact: { id: 'a1' }, etag: '"v1"' });
      expect(axiosGet).toHaveBeenCalledWith('/artifacts/a1');
    });

    it('sends the ETag it read as If-Match and answers the new one', async () => {
      axiosPatch.mockResolvedValue({ data: { id: 'a1' }, headers: { etag: '"v2"' } });
      const saved = await updateArtifactAtVersion('a1', { content: 'x' }, '"v1"');
      expect(axiosPatch).toHaveBeenCalledWith('/artifacts/a1', { content: 'x' }, { headers: { 'If-Match': '"v1"' } });
      expect(saved.etag).toBe('"v2"');
    });

    it('answers a stale version with the current ETag', async () => {
      axiosPatch.mockRejectedValue({ response: { status: 412, headers: { etag: '"v3"' } } });
      const refused = updateArtifactAtVersion('a1', { content: 'x' }, '"v1"');
      await expect(refused).rejects.toBeInstanceOf(ArtifactChangedError);
      await expect(refused).rejects.toMatchObject({ etag: '"v3"' });
    });

    it('two editors at one version: the first save lands, the second is refused and reads the newer one', async () => {
      // One stored artifact, versioned the way Mantle versions it: a save at a stale If-Match is a 412.
      const stored = { version: 1, content: 'base' };
      const tag = () => `"v${stored.version}"`;
      axiosGet.mockImplementation(async () => ({ data: { id: 'a1', content: stored.content }, headers: { etag: tag() } }));
      axiosPatch.mockImplementation(async (_url: string, body: { content: string }, cfg: { headers: Record<string, string> }) => {
        if (cfg.headers['If-Match'] !== tag()) throw { response: { status: 412, headers: { etag: tag() } } };
        stored.version += 1;
        stored.content = body.content;
        return { data: { id: 'a1', content: stored.content }, headers: { etag: tag() } };
      });

      const first = await readArtifactVersion('a1');
      const second = await readArtifactVersion('a1');
      expect(second.etag).toBe(first.etag);

      await expect(updateArtifactAtVersion('a1', { content: 'first' }, first.etag)).resolves.toMatchObject({ etag: '"v2"' });
      await expect(updateArtifactAtVersion('a1', { content: 'second' }, second.etag)).rejects.toBeInstanceOf(ArtifactChangedError);
      expect(stored.content).toBe('first');

      const newer = await readArtifactVersion('a1');
      expect(newer).toEqual({ artifact: { id: 'a1', content: 'first' }, etag: '"v2"' });
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Artifact CRUD
  // ─────────────────────────────────────────────────────────────────────────────

  describe('createArtifact', () => {
    it('has Crystal name it, then POSTs what it named to /artifacts', async () => {
      const artifact = { id: 'art-1', collection_id: 'ws-1', state: 'live' };
      const named = { container_id: 'ws-1', context: '{"title":"Hello"}', content: 'body text', name: 'Hello' };
      mockPost.mockResolvedValueOnce(named).mockResolvedValueOnce(artifact);

      const result = await createArtifact('ws-1', '{"title":"Hello"}', 'body text');

      expect(mockPost).toHaveBeenNthCalledWith(1, '/types/name', {
        container_id: 'ws-1',
        context: '{"title":"Hello"}',
        content: 'body text',
      });
      expect(mockPost).toHaveBeenNthCalledWith(2, '/artifacts', { ...named, create_key: expect.any(String) });
      expect(result).toEqual(artifact);
    });

    it('omits content when not provided', async () => {
      mockPost.mockResolvedValueOnce({ id: 'art-2' });

      await createArtifact('ws-1', '{}');

      const [, body] = mockPost.mock.calls[0];
      expect(body.content).toBeUndefined();
    });
  });

  describe('a create sent again', () => {
    const named = { container_id: 'ws-1', context: '{}', name: 'Untitled' };
    const artifact = { id: 'art-1', name: 'Untitled' };
    const timedOut = () => Object.assign(new Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED' });
    const conflict = () => Object.assign(new Error('Request failed with status code 409'), { response: { status: 409 } });
    const creates = () => mockPost.mock.calls.filter(([url]) => url === '/artifacts');

    it('the page stopped waiting: the same body goes again with the same create_key, and resolves with the artifact', async () => {
      mockPost.mockResolvedValueOnce(named).mockRejectedValueOnce(timedOut()).mockResolvedValueOnce(artifact);

      await expect(createArtifact('ws-1', '{}')).resolves.toEqual(artifact);

      const [first, second] = creates();
      expect(creates()).toHaveLength(2);
      expect(first[1].create_key).toEqual(expect.any(String));
      expect(second[1]).toEqual(first[1]);
      expect(mockPost.mock.calls.filter(([url]) => url === '/types/name')).toHaveLength(1);
    });

    it('a 409 then a 200 resolves with the artifact', async () => {
      mockPost.mockResolvedValueOnce(named).mockRejectedValueOnce(conflict()).mockResolvedValueOnce(artifact);

      await expect(createArtifact('ws-1', '{}')).resolves.toEqual(artifact);

      const [first, second] = creates();
      expect(second[1].create_key).toBe(first[1].create_key);
    });

    it('a 409 after the page stopped waiting means the first create is still being stored: the timeout is thrown', async () => {
      mockPost.mockResolvedValueOnce(named).mockRejectedValueOnce(timedOut()).mockRejectedValueOnce(conflict());

      await expect(createArtifact('ws-1', '{}')).rejects.toMatchObject({ code: 'ECONNABORTED' });
      expect(creates()).toHaveLength(2);
    });

    it('a 409 on both sends is a real conflict and is thrown', async () => {
      mockPost.mockResolvedValueOnce(named).mockRejectedValueOnce(conflict()).mockRejectedValueOnce(conflict());

      await expect(createArtifact('ws-1', '{}')).rejects.toMatchObject({ response: { status: 409 } });
      expect(creates()).toHaveLength(2);
    });

    it('an error Mantle answered with is thrown at once, not sent again', async () => {
      mockPost.mockResolvedValueOnce(named)
        .mockRejectedValueOnce(Object.assign(new Error('forbidden'), { response: { status: 403 } }));

      await expect(createArtifact('ws-1', '{}')).rejects.toMatchObject({ response: { status: 403 } });
      expect(creates()).toHaveLength(1);
    });

    it('two separate creates send different keys', async () => {
      mockPost.mockResolvedValueOnce(named).mockResolvedValueOnce(artifact)
        .mockResolvedValueOnce(named).mockResolvedValueOnce(artifact);

      await createArtifact('ws-1', '{}');
      await createArtifact('ws-1', '{}');

      const [first, second] = creates();
      expect(first[1].create_key).not.toBe(second[1].create_key);
    });
  });

  describe('getArtifact', () => {
    it('GETs /artifacts/{id}', async () => {
      const artifact = { id: 'art-1', state: 'live' };
      mockGet.mockResolvedValueOnce(artifact);

      const result = await getArtifact('art-1');

      expect(mockGet).toHaveBeenCalledWith('/artifacts/art-1');
      expect(result).toEqual(artifact);
    });
  });

  describe('updateArtifact', () => {
    it('PATCHes /artifacts/{id} with the updates payload', async () => {
      const updated = { id: 'art-1', state: 'live' };
      mockPatch.mockResolvedValueOnce(updated);

      const result = await updateArtifact('art-1', { context: '{"title":"New"}' });

      expect(mockPatch).toHaveBeenCalledWith('/artifacts/art-1', {
        context: '{"title":"New"}',
      });
      expect(result).toEqual(updated);
    });
  });

  describe('deleteArtifact', () => {
    it('DELETEs /artifacts/{id}', async () => {
      mockDel.mockResolvedValueOnce(undefined);

      await deleteArtifact('art-1');

      expect(mockDel).toHaveBeenCalledWith('/artifacts/art-1');
    });
  });

  describe('Trash', () => {
    it('trashArtifact POSTs /artifacts/{id}/trash', async () => {
      mockPost.mockResolvedValueOnce({ id: 'art-1', state: 'archived' });
      await trashArtifact('art-1');
      expect(mockPost).toHaveBeenCalledWith('/artifacts/art-1/trash');
    });

    it('listTrash reads /artifacts/trash as a list', async () => {
      mockGetList.mockResolvedValueOnce([{ id: 'art-1', purge_after: '2026-11-13T00:00:00Z' }]);
      const items = await listTrash();
      expect(mockGetList).toHaveBeenCalledWith('/artifacts/trash');
      expect(items[0].purge_after).toBe('2026-11-13T00:00:00Z');
    });
  });

  describe('addToContainer', () => {
    it('POSTs /artifacts with container_id and source_artifact_id', async () => {
      mockPost.mockResolvedValueOnce({ id: 'v2', root_id: 'r1' });
      const res = await addToContainer('c1', 'v1');
      expect(mockPost).toHaveBeenCalledWith('/artifacts', { container_id: 'c1', source_artifact_id: 'v1' });
      expect(res.id).toBe('v2');
    });

    it('sends before_id when given', async () => {
      mockPost.mockResolvedValueOnce({ id: 'v3' });
      await addToContainer('ws-1', 'r1', 'm-2');
      expect(mockPost).toHaveBeenCalledWith('/artifacts', { container_id: 'ws-1', source_artifact_id: 'r1', before_id: 'm-2' });
    });
  });

  describe('addItemToContainer', () => {
    it('is named at Crystal, then made at /artifacts — same shape as createArtifact', async () => {
      mockPost.mockResolvedValueOnce({ container_id: 'col-1', context: '{"title":"Imported"}', content: 'some content' })
        .mockResolvedValueOnce({ id: 'art-3' });

      await addItemToContainer('col-1', '{"title":"Imported"}', 'some content');

      expect(mockPost).toHaveBeenCalledWith('/artifacts', {
        container_id: 'col-1',
        context: '{"title":"Imported"}',
        content: 'some content',
        create_key: expect.any(String),
      });
    });

    it('omits content when not provided', async () => {
      mockPost.mockResolvedValueOnce({ id: 'art-4' });

      await addItemToContainer('col-1', '{}');

      const [, body] = mockPost.mock.calls[0];
      expect(body.content).toBeUndefined();
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Invoke
  // ─────────────────────────────────────────────────────────────────────────────

  describe('invokeArtifact', () => {
    it('POSTs to /artifacts/{id}/op/invoke with all fields', async () => {
      const invokeResult = { status: 'completed', output: 'result text' };
      mockPost.mockResolvedValueOnce(invokeResult);

      const result = await invokeArtifact(
        'op-1',
        'run this',
        { strategy: 'fast' },
        'ws-1',
        ['art-a', 'art-b'],
      );

      expect(mockPost).toHaveBeenCalledWith('/artifacts/op-1/op/invoke', {
        input: 'run this',
        params: { strategy: 'fast' },
        workspace_id: 'ws-1',
        artifacts: ['art-a', 'art-b'],
      });
      expect(result).toEqual(invokeResult);
    });

    it('sends undefined fields when optional args are omitted', async () => {
      mockPost.mockResolvedValueOnce({ status: 'completed' });

      await invokeArtifact('op-2');

      const [, body] = mockPost.mock.calls[0];
      expect(body.input).toBeUndefined();
      expect(body.params).toBeUndefined();
      expect(body.workspace_id).toBeUndefined();
      expect(body.artifacts).toBeUndefined();
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Search
  // ─────────────────────────────────────────────────────────────────────────────

  describe('searchArtifacts', () => {
    it('POSTs to /artifacts/recall with query_text', async () => {
      const searchResult = { hits: [], total: 0 };
      mockPost.mockResolvedValueOnce(searchResult);

      const result = await searchArtifacts('machine learning');

      expect(mockPost).toHaveBeenCalledWith('/artifacts/recall', {
        query_text: 'machine learning',
        scope: undefined,
      });
      expect(result).toEqual(searchResult);
    });

    it('forwards scope, and does NOT send contentTypes', async () => {
      // `ArtifactRecallRequest` has no `content_types`; mantle's router names it among the fields
      // it stopped reading. Sending it claimed a filter that was never applied — a caller narrowing
      // by type got every type back, with no error to notice. Pinned so it cannot return.
      mockPost.mockResolvedValueOnce({ hits: [], total: 0 });

      await searchArtifacts('science', {
        scope: ['ws-1', 'col-1'],
        contentTypes: ['application/pdf'],
      });

      const [, body] = mockPost.mock.calls[0];
      expect(body.scope).toEqual(['ws-1', 'col-1']);
      expect(body.content_types).toBeUndefined();
      expect(body.source_types).toBeUndefined();
    });

    it('handles partial options (only scope provided)', async () => {
      mockPost.mockResolvedValueOnce({ hits: [], total: 0 });

      await searchArtifacts('art', { scope: ['ws-2'] });

      const [, body] = mockPost.mock.calls[0];
      expect(body.scope).toEqual(['ws-2']);
      expect(body.source_types).toBeUndefined();
      expect(body.content_types).toBeUndefined();
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Grant management
  // ─────────────────────────────────────────────────────────────────────────────

  // Review 15: every invite or grant is made through `collections.createGrant`, naming Origin's
  // preview the owner confirmed. No wrapper here makes one without it.
  describe('no legacy grant wrapper', () => {
    it('artifacts makes no grant, and collections resends no invite, without a preview', async () => {
      const artifacts = await import('../artifacts');
      const collections = await import('../collections');
      expect('createGrant' in artifacts).toBe(false);
      // Grants are read, changed and revoked through collections.ts only.
      for (const name of ['getGrant', 'updateGrant', 'deleteGrant']) expect(name in artifacts).toBe(false);
      expect('resendInvite' in collections).toBe(false);
    });
  });

  describe('claimInvite', () => {
    it('claims at Origin, never through Mantle (review 12)', async () => {
      const sent: string[] = [];
      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        sent.push(url);
        return new Response(JSON.stringify({ outcome: 'appended', resource_id: 'r-1' }),
                            { status: 200 });
      }));
      const result = await claimInvite('invite-token-abc');
      expect(mockPost).not.toHaveBeenCalled();
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatch(/\/auth\/me\/authority\/claim$/);
      expect(result.resource_id).toBe('r-1');
      vi.unstubAllGlobals();
    });
  });

  describe('acceptGrant', () => {
    it('POSTs to /grants/{id}/accept with an empty body', async () => {
      const grant = { id: 'g-6', accepted: true };
      mockPost.mockResolvedValueOnce(grant);

      const result = await acceptGrant('g-6');

      expect(mockPost).toHaveBeenCalledWith('/grants/g-6/accept', {});
      expect(result).toEqual(grant);
    });
  });
});
