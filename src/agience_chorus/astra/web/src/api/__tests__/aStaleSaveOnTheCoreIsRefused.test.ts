// On the core, a save names the version it was read at: a save at the current version is written
// and answers the new one, and a save at a version the node has moved past is refused (412) with
// nothing written, so a stale tab cannot write over a newer change.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const node = { id: 'n1', content_type: 'text/markdown', created_at: 1, updated_at: 2, context: {}, content: 'a', version: 'v1' };
const sent: Array<string | undefined> = [];

vi.mock('axios', () => {
  const instance = {
    get: vi.fn(async () => ({ data: { ...node }, headers: {} })),
    put: vi.fn(async (_url: string, body: { content?: string }, config?: { headers?: Record<string, string> }) => {
      const ifMatch = config?.headers?.['If-Match'];
      sent.push(ifMatch);
      if (ifMatch && ifMatch.replace(/"/g, '') !== node.version) {
        throw Object.assign(new Error('412'), { response: { status: 412, headers: {}, data: { detail: { current: node.version } } } });
      }
      node.content = String(body.content);
      node.version = `v${Number(node.version.slice(1)) + 1}`;
      return { data: { ...node }, headers: {} };
    }),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
    defaults: { headers: { common: {} } },
  };
  return { default: { create: () => instance, ...instance }, create: () => instance };
});

import { ArtifactChangedError, readArtifactVersion, updateArtifactAtVersion } from '../artifacts';

describe('a save on the core', () => {
  beforeEach(() => {
    Object.assign(node, { content: 'a', version: 'v1' });
    sent.length = 0;
  });

  it('at the version read is written and answers the new version', async () => {
    const read = await readArtifactVersion('n1');
    expect(read.etag).toBe('"v1"');
    const saved = await updateArtifactAtVersion('n1', { content: 'b' }, read.etag);
    expect(sent).toEqual(['"v1"']);
    expect(saved.etag).toBe('"v2"');
    expect(node.content).toBe('b');
  });

  it('at a version the node moved past is refused, and nothing is written', async () => {
    const first = await readArtifactVersion('n1');
    const second = await readArtifactVersion('n1');
    await updateArtifactAtVersion('n1', { content: 'from the first tab' }, first.etag);
    const stale = updateArtifactAtVersion('n1', { content: 'from the second tab' }, second.etag);
    await expect(stale).rejects.toBeInstanceOf(ArtifactChangedError);
    await expect(stale).rejects.toMatchObject({ etag: '"v2"' });
    expect(node.content).toBe('from the first tab');
  });
});
