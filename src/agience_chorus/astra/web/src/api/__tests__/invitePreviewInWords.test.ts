// Origin's preview before an invite reads in words: the item by its title, the reader as You and
// an item they made as made by you, each other person by name, and counts in correct English.
import { describe, expect, it } from 'vitest';

import { describeGrantee, describeItem, describeParent, type OriginPreview } from '../authority';

const READER = { id: 'user-1', name: 'Ada Reader' };

function preview(over: Partial<OriginPreview> = {}): OriginPreview {
  return {
    resource_id: '032f6397-0000-4000-8000-000000000000',
    parents: ['parent-1'],
    parent_details: [{ id: 'parent-1', creator: 'Bo Other', created_at: '2026-12-01T10:00:00Z' }],
    resource_detail: { id: '032f6397-0000-4000-8000-000000000000', creator: 'Ada Reader',
                       created_at: '2026-12-04T10:00:00Z', members: 1, grantees: 1 },
    grantees: [],
    preview: 'DIGEST',
    ...over,
  };
}

describe('the invite preview, in words', () => {
  it('names the item by title, its maker as you, and counts one member and one grant', () => {
    expect(describeItem(preview(), 'Pilot', READER))
      .toBe('“Pilot”, made by you on 2026-12-04, with 1 member and 1 grant');
  });

  it('counts more than one in the plural, and names another maker', () => {
    const p = preview({ resource_detail: { id: 'x', creator: 'Bo Other', created_at: null, members: 3,
                                           grantees: 0 } });
    expect(describeItem(p, 'Pilot', READER))
      .toBe('“Pilot”, made by Bo Other on an unknown day, with 3 members and 0 grants');
  });

  it('falls back to the id when the store gives no title', () => {
    expect(describeItem(preview(), undefined, READER)).toMatch(/^032f6397-/);
  });

  it('names a parent by its title where the store gives one', () => {
    expect(describeParent(preview(), 'parent-1', 'Team', READER)).toBe('Team');
    expect(describeParent(preview(), 'parent-1')).toBe('parent-1 (made by Bo Other on 2026-12-01)');
  });

  it('names the reader as You and another person by name, without their id', () => {
    const g = { resource_id: 'r', grantee_id: 'user-1', grantee_type: 'user', effect: 'allow', actions: ['read'] };
    expect(describeGrantee(g, READER)).toBe('You');
    expect(describeGrantee({ ...g, grantee_id: 'user-2', grantee_name: 'Bo Other' }, READER)).toBe('Bo Other');
    expect(describeGrantee({ ...g, grantee_id: '57848432-aaaa' }, READER)).toBe('Someone (57848432)');
    expect(describeGrantee({ ...g, grantee_type: 'invite' }, READER)).toBe('an invite');
  });
});
