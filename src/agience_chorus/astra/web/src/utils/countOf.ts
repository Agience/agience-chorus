/** A count with its noun, singular for one: `countOf(1, 'artifact')` is "1 artifact", and
 *  `countOf(0, 'artifact')` and `countOf(2, 'artifact')` are "0 artifacts" and "2 artifacts".
 *  A noun whose plural is not the noun plus "s" passes it. */
export function countOf(n: number, noun: string, plural: string = `${noun}s`): string {
  return `${n} ${n === 1 ? noun : plural}`
}
