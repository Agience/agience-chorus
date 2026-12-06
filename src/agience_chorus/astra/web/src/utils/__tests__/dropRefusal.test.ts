import { describe, expect, it } from 'vitest';

import { DROP_REFUSAL_FALLBACK, refusalReasons } from '../dropRefusal';

describe('refusalReasons', () => {
  it('says each reason the server gave once', () => {
    expect(refusalReasons({
      accepted: [], refused: ['a', 'b', 'c'],
      failed: [
        { artifact_id: 'a', detail: 'That artifact is archived.' },
        { artifact_id: 'b', detail: ' That artifact is archived. ' },
        { artifact_id: 'c', detail: 'You may not add to this collection.' },
      ],
    })).toBe('That artifact is archived.; You may not add to this collection.');
  });

  it('says why in words when the server gave no reason', () => {
    expect(refusalReasons({ accepted: [], refused: ['a'] })).toBe(DROP_REFUSAL_FALLBACK);
    expect(refusalReasons({ accepted: [], refused: ['a'], failed: [{ artifact_id: 'a', detail: '' }] }))
      .toBe(DROP_REFUSAL_FALLBACK);
  });
});
