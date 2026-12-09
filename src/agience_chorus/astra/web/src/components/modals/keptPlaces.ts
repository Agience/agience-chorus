import type { CollectionResponse } from '../../api/types';

// The last listing of places this page read, and whose it is: the picker shows it at once on that
// person's next open while a fresh one is read, so it never waits on the listing to show what they
// already have. Another person signed in on the page never sees it.
let lastListed: { who: string; rows: CollectionResponse[] } | null = null;

/** The kept listing when it is `who`'s, else null. */
export const keptFor = (who: string): CollectionResponse[] | null =>
  (lastListed && lastListed.who === who ? lastListed.rows : null);

/** Keep `rows` as `who`'s last listing. */
export function keepPlaces(who: string, rows: CollectionResponse[]): void { lastListed = { who, rows }; }

/** Forget the kept listing (tests start from nothing). */
export function forgetKeptPlaces(): void { lastListed = null; }
