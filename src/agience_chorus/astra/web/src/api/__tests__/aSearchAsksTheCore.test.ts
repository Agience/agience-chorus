// A search asks Mantle's /core with the panel's choices written into the query text, and answers
// the nodes it finds as hits with their artifacts.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api', () => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() }));

import { get } from '../api';
import { searchChoices, searchGlobal, searchWorkspace } from '../search';

const node = (id: string) => ({ id, content_type: 'text/plain', created_at: 1, updated_at: 2, context: { title: id }, covers: 2 });

describe('a search', () => {
  beforeEach(() => {
    vi.mocked(get).mockReset();
    vi.mocked(get).mockResolvedValue({ items: [node('r1'), node('r2')] });
  });

  it('asks /core/search and answers its nodes as hits in order', async () => {
    const found = await searchGlobal({ query_text: 'foo' });
    expect(vi.mocked(get).mock.calls[0]).toEqual(['/core/search', { params: { q: 'foo' } }]);
    expect(found.hits.map((h) => h.root_id)).toEqual(['r1', 'r2']);
    expect(found.artifacts?.map((a) => a.name)).toEqual(['r1', 'r2']);
  });

  it('writes the panel choices into the query text', async () => {
    await searchGlobal({ query_text: 'quasar "lantern"', exact: true, tag: 'Alpha Test',
                         tag_exact: true, types: ['text/plain', ' text/html ', 'a,b'] });
    expect(vi.mocked(get).mock.calls[0][1]).toEqual(
      { params: { q: '="quasar lantern" tag:="Alpha Test" type:text/plain,text/html' } });
  });

  it('runs a loose tag as one word', async () => {
    await searchGlobal({ query_text: '131026', tag: 'alpha test', types: ['text/markdown'] });
    expect(vi.mocked(get).mock.calls[0][1]).toEqual({ params: { q: '131026 tag:alphatest type:text/markdown' } });
  });

  it('keeps a workspace search within its workspace', async () => {
    await searchWorkspace({ query_text: '', collection_id: 'ws1', types: ['text/markdown'] });
    expect(vi.mocked(get).mock.calls[0][1]).toEqual({ params: { q: 'type:text/markdown collection_id:ws1' } });
  });

  it('answers a picker the ids it finds, of the types asked: titles holding the text first', async () => {
    vi.mocked(get).mockImplementation((async (url: string) => (url.startsWith('/core/visible')
      ? { items: [node('board')] } : { items: [node('r1'), node('r2')] })) as never);
    expect(await searchChoices('boar', ['text/plain'])).toEqual(['board', 'r1', 'r2']);
    const urls = vi.mocked(get).mock.calls.map((c) => c[0]);
    expect(urls).toContain('/core/visible?content_type=text%2Fplain&action=read&named=boar');
    expect(vi.mocked(get).mock.calls.find((c) => c[0] === '/core/search')?.[1])
      .toEqual({ params: { q: 'boar type:text/plain' } });
  });
});
