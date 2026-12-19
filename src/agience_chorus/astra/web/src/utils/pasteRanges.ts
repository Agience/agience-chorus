/**
 * Paste ranges for the authorship record (FR-044): the [start, end) ranges of the editor text that were pasted
 * since the last save. The server diffs each write against the stored text and marks the inserted characters
 * inside a paste range as pasted; the editor only says which ranges the clipboard put there.
 */

/** Where a paste came from: an artifact the text was copied out of, else an outside app. */
export type Source = { artifact: string } | { app: string };

/** A pasted range, with its source when it is known; the clipboard otherwise. */
export type Range = [number, number] | [number, number, Source];

/**
 * The ranges after one edit turned `prev` into `next`. `pasted` marks the edit as a paste: `true`, or the paste's
 * `Source` when it is known.
 */
export function trackEdit(ranges: Range[], prev: string, next: string, pasted: boolean | Source): Range[] {
  let start = 0;
  const shortest = Math.min(prev.length, next.length);
  while (start < shortest && prev[start] === next[start]) start++;
  let tail = 0;
  while (tail < shortest - start && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const oldEnd = prev.length - tail;
  const newEnd = next.length - tail;
  const shift = newEnd - oldEnd;

  const out: Range[] = [];
  const range = (s: number, e: number, source?: Source): Range => (source ? [s, e, source] : [s, e]);
  for (const [s, e, source] of ranges) {
    if (e <= start) out.push(range(s, e, source));
    else if (s >= oldEnd) out.push(range(s + shift, e + shift, source));
    else {
      // The edit overlaps this range: keep the parts on either side of it.
      if (s < start) out.push(range(s, start, source));
      if (e > oldEnd) out.push(range(newEnd, e + shift, source));
    }
  }
  if (pasted && newEnd > start) out.push(range(start, newEnd, pasted === true ? undefined : pasted));
  return out;
}

/** The ranges as the `pastes` argument of Astra's record_write. */
export function pastesArg(ranges: Range[]): string {
  return JSON.stringify(ranges.map(([s, e, source]) => [s, e, source ?? { app: 'clipboard' }]));
}
