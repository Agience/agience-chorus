import { describe, expect, it } from 'vitest';

import { getSearchableTypes } from '../content-types';

// The search's Type list names each type once: two types with one name could not be told apart, and each would
// find only its own half of what reads as that type.
describe('the types a person can search for', () => {
  it('share no name', () => {
    const labels = getSearchableTypes().map((t) => t.label);
    expect(labels.filter((l, i) => labels.indexOf(l) !== i)).toEqual([]);
  });
});
