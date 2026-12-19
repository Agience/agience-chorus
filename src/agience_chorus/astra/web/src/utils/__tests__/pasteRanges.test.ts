import { describe, expect, it } from 'vitest';
import { pastesArg, trackEdit } from '../pasteRanges';

describe('trackEdit', () => {
  it('records a paste as the range it inserted', () => {
    expect(trackEdit([], 'start end', 'start quoted end', true)).toEqual([[6, 13]]);
  });

  it('records nothing for typing', () => {
    expect(trackEdit([], 'ab', 'abc', false)).toEqual([]);
  });

  it('shifts a paste range when text is typed before it', () => {
    expect(trackEdit([[2, 5]], 'abXYZ', 'QabXYZ', false)).toEqual([[3, 6]]);
  });

  it('leaves a paste range alone when text is typed after it', () => {
    expect(trackEdit([[0, 3]], 'XYZ', 'XYZab', false)).toEqual([[0, 3]]);
  });

  it('cuts a typed edit out of a paste range', () => {
    expect(trackEdit([[0, 6]], 'abcdef', 'abQdef', false)).toEqual([[0, 2], [3, 6]]);
  });

  it('drops a paste range that was deleted', () => {
    expect(trackEdit([[2, 4]], 'abXYcd', 'abcd', false)).toEqual([]);
  });

  it('keeps a second paste beside the first', () => {
    expect(trackEdit([[0, 2]], 'XYab', 'XYabPQ', true)).toEqual([[0, 2], [4, 6]]);
  });

  it('records a paste copied out of an artifact with that artifact as its source', () => {
    expect(trackEdit([], 'ab', 'abXY', { artifact: 'n-1' })).toEqual([[2, 4, { artifact: 'n-1' }]]);
  });

  it('keeps the source of a range a typed edit cuts or shifts', () => {
    const src = { artifact: 'n-1' };
    expect(trackEdit([[0, 6, src]], 'abcdef', 'abQdef', false)).toEqual([[0, 2, src], [3, 6, src]]);
    expect(trackEdit([[2, 5, src]], 'abXYZ', 'QabXYZ', false)).toEqual([[3, 6, src]]);
  });
});

describe('pastesArg', () => {
  it('names the clipboard as the source of each range', () => {
    expect(JSON.parse(pastesArg([[1, 3]]))).toEqual([[1, 3, { app: 'clipboard' }]]);
  });

  it('names the artifact a range was copied out of', () => {
    expect(JSON.parse(pastesArg([[1, 3, { artifact: 'n-1' }], [4, 5]])))
      .toEqual([[1, 3, { artifact: 'n-1' }], [4, 5, { app: 'clipboard' }]]);
  });
});
