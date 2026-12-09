/**
 * Paste ranges for the authorship record (FR-044): the [start, end) ranges of the editor text that were pasted
 * since the last save. The server diffs each write against the stored text and marks the inserted characters
 * inside a paste range as pasted; the editor only says which ranges the clipboard put there.
 */

export type Range = [number, number];

/** The ranges after one edit turned `prev` into `next`; `pasted` marks the edit as a paste. */
export function trackEdit(ranges: Range[], prev: string, next: string, pasted: boolean): Range[] {
  let start = 0;
  const shortest = Math.min(prev.length, next.length);
  while (start < shortest && prev[start] === next[start]) start++;
  let tail = 0;
  while (tail < shortest - start && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const oldEnd = prev.length - tail;
  const newEnd = next.length - tail;
  const shift = newEnd - oldEnd;

  const out: Range[] = [];
  for (const [s, e] of ranges) {
    if (e <= start) out.push([s, e]);
    else if (s >= oldEnd) out.push([s + shift, e + shift]);
    else {
      // The edit overlaps this range: keep the parts on either side of it.
      if (s < start) out.push([s, start]);
      if (e > oldEnd) out.push([newEnd, e + shift]);
    }
  }
  if (pasted && newEnd > start) out.push([start, newEnd]);
  return out;
}

/** The ranges as the `pastes` argument of Astra's record_write. */
export function pastesArg(ranges: Range[]): string {
  return JSON.stringify(ranges.map(([s, e]) => [s, e, { app: 'clipboard' }]));
}
