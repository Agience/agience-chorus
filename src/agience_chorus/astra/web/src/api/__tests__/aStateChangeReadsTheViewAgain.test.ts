// The container view's held members take a live list's saves in place, but an archive in place (a
// member whose state changes) is read again, so the Archived chip counts it at once.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({ get: vi.fn(), getList: vi.fn(), post: vi.fn(), postList: vi.fn(), patch: vi.fn(),
  del: vi.fn(), put: vi.fn() }));

import { withLive, type ViewMembers } from '../collections';

const held = (): ViewMembers => ({
  live: [{ id: 'a1', state: 'live', content: 'old' }, { id: 'a2', state: 'live' }] as never,
  archived: [],
});

describe('withLive', () => {
  it('merges a saved member in place', () => {
    const got = withLive(held(), [{ id: 'a1', state: 'live', content: 'new' } as never, { id: 'a2', state: 'live' }]);
    expect(got?.live[0]).toMatchObject({ id: 'a1', content: 'new' });
    expect(got?.archived).toEqual([]);
  });

  it('asks for a new read when a member is archived in place', () => {
    expect(withLive(held(), [{ id: 'a1', state: 'archived' }, { id: 'a2', state: 'live' }])).toBeNull();
  });

  it('asks for a new read when a member comes or goes', () => {
    expect(withLive(held(), [{ id: 'a1', state: 'live' }])).toBeNull();
  });

  it('takes a member listed with no state as unchanged', () => {
    expect(withLive(held(), [{ id: 'a1' }, { id: 'a2' }])).not.toBeNull();
  });
});
