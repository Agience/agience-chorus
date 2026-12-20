import { describe, expect, it } from 'vitest';

import { deriveTypeLabel } from '../type-label';

describe('deriveTypeLabel', () => {
  it('names a vendor MIME by every part after its vendor, in sentence case', () => {
    expect(deriveTypeLabel('application/vnd.agience.change+json')).toBe('Change');
    expect(deriveTypeLabel('application/vnd.agience.comment.run+json')).toBe('Comment run');
    expect(deriveTypeLabel('application/vnd.agience.llm-connection+json')).toBe('Llm connection');
    expect(deriveTypeLabel('application/vnd.agience.type_definition')).toBe('Type definition');
  });

  it('leaves a type that is not a vendor MIME as it is', () => {
    expect(deriveTypeLabel('text/markdown')).toBe('text/markdown');
    expect(deriveTypeLabel('*/*')).toBe('*/*');
  });
});
