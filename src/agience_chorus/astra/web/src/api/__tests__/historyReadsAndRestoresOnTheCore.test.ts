// History lists a card's versions from Mantle's /core (the current one, then each earlier one),
// reads one back and restores it, never through /artifacts (B-6915).
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api', () => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() }));

import { get, post } from '../api';
import { getVersion, listVersions, restoreVersion } from '../history';

const now = { id: 'n1', content_type: 'text/markdown', created_at: 1, updated_at: 30, version: 'v3',
              context: { title: 'third' }, content: 'three' };
const first = { ...now, updated_at: 10, version: 'v1', context: { title: 'first' }, content: 'one' };

describe('History on the core', () => {
  beforeEach(() => {
    vi.mocked(get).mockReset();
    vi.mocked(post).mockReset();
    vi.mocked(get).mockImplementation(async (path: string) => {
      if (path === '/core/nodes/n1') return now;
      if (path === '/core/nodes/n1/versions') {
        return { items: [{ version: 'v2', updated_at: 20, title: 'second' }, { version: 'v1', updated_at: 10, title: 'first' }] };
      }
      if (path === '/core/nodes/n1/versions/v1') return first;
      throw new Error(`unexpected ${path}`);
    });
  });

  it('lists the current version, then each earlier one, newest first', async () => {
    const page = await listVersions('n1');
    expect(page.items.map((v) => [v.id, v.current, v.title, v.parent_id])).toEqual([
      ['v3', true, 'third', 'v2'], ['v2', false, 'second', 'v1'], ['v1', false, 'first', null]]);
  });

  it('reads a version back and restores it', async () => {
    const was = await getVersion('n1', 'v1');
    expect([was.name, was.content]).toEqual(['first', 'one']);
    expect((await getVersion('n1', 'v3')).name).toBe('third');
    vi.mocked(post).mockResolvedValue({ ...first, updated_at: 40, version: 'v4' });
    const back = await restoreVersion('n1', 'v1');
    expect(vi.mocked(post).mock.calls[0][0]).toBe('/core/nodes/n1/versions/v1/restore');
    expect([back.name, back.content]).toEqual(['first', 'one']);
    const asked = [...vi.mocked(get).mock.calls, ...vi.mocked(post).mock.calls].map((c) => String(c[0]));
    expect(asked.every((p) => p.startsWith('/core/'))).toBe(true);
  });
});
