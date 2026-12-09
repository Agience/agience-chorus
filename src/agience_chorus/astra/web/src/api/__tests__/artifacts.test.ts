// src/api/__tests__/artifacts.test.ts
// Tests for api/artifacts.ts: artifacts through Mantle's /core, invokes and grants
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api', () => ({
  default: { get: vi.fn(), patch: vi.fn() },
  get: vi.fn(),
  getList: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  isTimeout: (err: { code?: string; response?: unknown } | null) =>
    !!err && !err.response && (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT'),
}));

import { get, post, put, del } from '../api';
import {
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
const mockPut = put as ReturnType<typeof vi.fn>;
const mockDel = del as ReturnType<typeof vi.fn>;

/** A node as /core answers it. */
const node = (id: string, extra: Record<string, unknown> = {}) => ({
  id, content_type: 'text/markdown', created_at: 1, updated_at: 2,
  context: { title: 'Hello' }, content: 'body text', ...extra,
});

describe('api/artifacts', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('a save at a version', () => {
    it('reads the artifact from the core', async () => {
      mockGet.mockResolvedValueOnce(node('a1'));
      const read = await readArtifactVersion('a1');
      expect(mockGet).toHaveBeenCalledWith('/core/nodes/a1');
      expect(read.artifact).toMatchObject({ id: 'a1', content: 'body text' });
    });

    it('writes the body to the core at the version it names and answers the node it wrote', async () => {
      mockPut.mockResolvedValueOnce(node('a1', { content: 'x' }));
      const saved = await updateArtifactAtVersion('a1', { content: 'x' }, '"v1"');
      expect(mockPut).toHaveBeenCalledWith('/core/nodes/a1', { context: null, content: 'x' },
        { headers: { 'If-Match': '"v1"' } });
      expect(saved.artifact).toMatchObject({ id: 'a1', content: 'x' });
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Artifact CRUD
  // ─────────────────────────────────────────────────────────────────────────────

  describe('createArtifact', () => {
    it('has Crystal name it, then makes what it named at /core/nodes', async () => {
      const named = { container_id: 'ws-1', context: '{"title":"Hello"}', content: 'body text', name: 'Hello' };
      mockPost.mockResolvedValueOnce(named).mockResolvedValueOnce(node('art-1'));

      const result = await createArtifact('ws-1', '{"title":"Hello"}', 'body text');

      expect(mockPost).toHaveBeenNthCalledWith(1, '/types/name', {
        container_id: 'ws-1',
        context: '{"title":"Hello"}',
        content: 'body text',
      });
      expect(mockPost).toHaveBeenNthCalledWith(2, '/core/nodes', {
        parent: 'ws-1',
        content_type: 'text/markdown',
        context: { title: 'Hello' },
        content: 'body text',
      });
      expect(result).toMatchObject({ id: 'art-1', root_id: 'art-1', name: 'Hello' });
    });

    it('omits content when not provided', async () => {
      mockPost.mockResolvedValueOnce({ container_id: 'ws-1', context: '{}' }).mockResolvedValueOnce(node('art-2'));

      await createArtifact('ws-1', '{}');

      const [, body] = mockPost.mock.calls[0];
      expect(body.content).toBeUndefined();
      expect(mockPost.mock.calls[1][1].content).toBeNull();
    });
  });

  describe('getArtifact', () => {
    it('reads /core/nodes/{id} as an artifact', async () => {
      mockGet.mockResolvedValueOnce(node('art-1'));

      const result = await getArtifact('art-1');

      expect(mockGet).toHaveBeenCalledWith('/core/nodes/art-1');
      expect(result).toMatchObject({ id: 'art-1', name: 'Hello', content: 'body text', state: 'live' });
    });
  });

  describe('updateArtifact', () => {
    it('PUTs the new context to /core/nodes/{id}', async () => {
      mockPut.mockResolvedValueOnce(node('art-1', { context: { title: 'New' } }));

      const result = await updateArtifact('art-1', { context: '{"title":"New"}' });

      expect(mockPut).toHaveBeenCalledWith('/core/nodes/art-1', { context: { title: 'New' }, content: null });
      expect(result).toMatchObject({ id: 'art-1', name: 'New' });
    });
  });

  describe('deleteArtifact', () => {
    it('DELETEs /core/nodes/{id}', async () => {
      mockDel.mockResolvedValueOnce(undefined);

      await deleteArtifact('art-1');

      expect(mockDel).toHaveBeenCalledWith('/core/nodes/art-1');
    });
  });

  describe('Trash', () => {
    it('trashArtifact POSTs /core/nodes/{id}/trash', async () => {
      mockPost.mockResolvedValueOnce(node('art-1', { state: 'archived' }));
      const trashed = await trashArtifact('art-1');
      expect(mockPost).toHaveBeenCalledWith('/core/nodes/art-1/trash');
      expect(trashed.state).toBe('archived');
    });

    it('listTrash reads /core/trash', async () => {
      mockGet.mockResolvedValueOnce({ items: [node('art-1', { state: 'archived' })] });
      const items = await listTrash();
      expect(mockGet).toHaveBeenCalledWith('/core/trash');
      expect(items.map((a) => a.id)).toEqual(['art-1']);
    });
  });

  describe('addToContainer', () => {
    it('places the artifact in the container through /core/nodes/{container}/children', async () => {
      mockPost.mockResolvedValueOnce(node('r1'));
      const res = await addToContainer('c1', 'r1');
      expect(mockPost).toHaveBeenCalledWith('/core/nodes/c1/children', { node: 'r1' });
      expect(res.id).toBe('r1');
    });
  });

  describe('addItemToContainer', () => {
    it('is named at Crystal, then made at /core/nodes, the same as createArtifact', async () => {
      mockPost.mockResolvedValueOnce({ container_id: 'col-1', context: '{"title":"Imported"}', content: 'some content' })
        .mockResolvedValueOnce(node('art-3'));

      await addItemToContainer('col-1', '{"title":"Imported"}', 'some content');

      expect(mockPost).toHaveBeenCalledWith('/core/nodes', {
        parent: 'col-1',
        content_type: 'text/markdown',
        context: { title: 'Imported' },
        content: 'some content',
      });
    });

    it('omits content when not provided', async () => {
      mockPost.mockResolvedValueOnce({ container_id: 'col-1', context: '{}' }).mockResolvedValueOnce(node('art-4'));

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
    it('asks /core/search with the query text and answers its nodes as hits', async () => {
      mockGet.mockResolvedValueOnce({ items: [node('n1', { covers: 2 })] });

      const result = await searchArtifacts('machine learning', { scope: ['ws-1'] });

      expect(mockGet).toHaveBeenCalledWith('/core/search', { params: { q: 'machine learning' } });
      expect(result.hits).toEqual([{ id: 'n1', root_id: 'n1', version_id: 'n1', score: 2 }]);
      expect(result.total).toBe(1);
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
