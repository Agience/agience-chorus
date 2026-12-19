import { beforeEach, describe, expect, it } from 'vitest';
import { noteCopy, sourceOfPaste, watchCopies } from '../copySource';

describe('copySource', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('names the artifact a pasted text was copied out of', () => {
    noteCopy('n-1', 'My own line.');
    expect(sourceOfPaste('My own line.')).toEqual({ artifact: 'n-1' });
    expect(sourceOfPaste('  My own\nline. ')).toEqual({ artifact: 'n-1' });
  });

  it('leaves any other paste to the clipboard', () => {
    noteCopy('n-1', 'My own line.');
    expect(sourceOfPaste('Something from a web page.')).toBeNull();
    expect(sourceOfPaste('')).toBeNull();
  });

  it('notes a copy made inside an element marked with its artifact', () => {
    watchCopies();
    document.body.innerHTML = '<div data-artifact-id="n-2"><textarea>typed here</textarea></div>';
    const field = document.querySelector('textarea') as HTMLTextAreaElement;
    field.setSelectionRange(0, 5);
    field.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(sourceOfPaste('typed')).toEqual({ artifact: 'n-2' });
  });

  it('notes nothing for a copy outside any artifact', () => {
    watchCopies();
    noteCopy('n-1', 'earlier');
    document.body.innerHTML = '<div><textarea>elsewhere</textarea></div>';
    const field = document.querySelector('textarea') as HTMLTextAreaElement;
    field.setSelectionRange(0, 9);
    field.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(sourceOfPaste('elsewhere')).toBeNull();
  });
});
