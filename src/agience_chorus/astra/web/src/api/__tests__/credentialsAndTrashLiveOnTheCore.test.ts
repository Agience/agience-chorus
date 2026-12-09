// A credential is listed, rewritten and deleted through /core, where it was
// made, and Trash shows when each item is deleted for good.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const CRED = 'application/vnd.agience.credential+json';
const calls: string[] = [];
const node = (id: string, extra: Record<string, unknown> = {}) => ({
  id, content_type: CRED, created_at: 1, updated_at: 1,
  context: { content_type: CRED, kind: 'api_key', provider: 'openai', label: id }, ...extra,
});

vi.mock('axios', () => {
  const answer = (method: string, url: string) => {
    calls.push(`${method} ${url.split('?')[0]}`);
    if (url.startsWith('/core/visible')) return { items: [node('c-1')] };
    if (url === '/core/trash') return { items: [node('t-1', { state: 'archived', purge_after: '2027-01-07T08:00:00Z' })] };
    if (url === '/core/nodes') return node('c-2');
    return { deleted: ['c-1'] };
  };
  const instance = {
    get: vi.fn(async (url: string) => ({ data: answer('get', url), headers: {} })),
    post: vi.fn(async (url: string) => ({ data: answer('post', url), headers: {} })),
    delete: vi.fn(async (url: string) => ({ data: answer('delete', url), headers: {} })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
    defaults: { headers: { common: {} } },
  };
  return { default: { create: () => instance, ...instance }, create: () => instance };
});

import { deleteSecret, listSecrets, rewriteSecret } from '../secrets';
import { listTrash } from '../artifacts';

describe('on the core', () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it('lists the credentials the person reaches', async () => {
    expect((await listSecrets()).map((s) => s.label)).toEqual(['c-1']);
    expect(calls).toEqual(['get /core/visible']);
  });

  it('rewrites and deletes a credential where it was made', async () => {
    await rewriteSecret('c-1', { type: 'api_key', provider: 'openai', label: 'c-2', value: 'v',
                                 allowed_endpoints: ['https://api.example.com'] });
    await deleteSecret('c-2');
    expect(calls.filter((c) => !c.startsWith('get'))).toEqual(
      ['post /core/nodes', 'delete /core/nodes/c-1', 'delete /core/nodes/c-2']);
  });

  it('shows when each item in Trash is deleted for good', async () => {
    expect((await listTrash())[0].purge_after).toBe('2027-01-07T08:00:00Z');
  });
});
