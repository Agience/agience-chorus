// A new artifact named after its type takes its name from its first line once it has one, and a
// name the person typed is never replaced (B-6152).
import { describe, it, expect } from 'vitest';
import { TITLED_BY, firstLine, titleFromFirstLine } from '../titleFromFirstLine';

const typeNamed = JSON.stringify({ content_type: 'text/markdown', title: 'Untitled Markdown', [TITLED_BY]: 'type' });

describe('a new artifact takes its name from its first line', () => {
  it('renames a type-named artifact from the first line on save, heading marks dropped', () => {
    const got = titleFromFirstLine(typeNamed, undefined, '\n# Pilot notes\nbody');
    expect(got?.title).toBe('Pilot notes');
    expect(got?.[TITLED_BY]).toBeUndefined();
    expect(got?.content_type).toBe('text/markdown');
  });

  it('keeps the placeholder while the content has no line yet', () => {
    expect(titleFromFirstLine(typeNamed, undefined, '   \n')).toBeUndefined();
  });

  it('never replaces a name the person typed', () => {
    const sent = JSON.stringify({ content_type: 'text/markdown', title: 'My plan', [TITLED_BY]: 'type' });
    const got = titleFromFirstLine(typeNamed, sent, '# Pilot notes');
    expect(got?.title).toBe('My plan');
    expect(got?.[TITLED_BY]).toBeUndefined();
  });

  it('leaves an artifact the person named alone, whatever its first line', () => {
    const named = JSON.stringify({ content_type: 'text/markdown', title: 'Untitled Markdown' });
    expect(titleFromFirstLine(named, undefined, '# Pilot notes')).toBeUndefined();
  });

  it('cuts a long first line as Crystal does', () => {
    expect(firstLine('x'.repeat(200))).toHaveLength(80);
  });
});
