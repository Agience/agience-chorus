import type { Member } from '@/api/collections';

// The last list of who has access to each item, as this page read it for one person: the Share
// dialog shows it at once on that person's next open while a fresh one is read. Another person
// signed in on the page never sees it.
const lastListed = new Map<string, Member[]>();

const keyOf = (who: string, itemId: string) => `${who}\u0000${itemId}`;

/** The kept members of `itemId` when `who` read them, else null. */
export const keptMembersFor = (who: string, itemId: string): Member[] | null =>
  (who ? lastListed.get(keyOf(who, itemId)) ?? null : null);

/** Keep `members` as `who`'s last read of `itemId`. */
export function keepMembers(who: string, itemId: string, members: Member[]): void {
  if (who) lastListed.set(keyOf(who, itemId), members);
}

/** Forget a kept list: `itemId`'s for `who`, when the person may no longer see it, or every one. */
export function forgetKeptMembers(who?: string, itemId?: string): void {
  if (who !== undefined && itemId !== undefined) lastListed.delete(keyOf(who, itemId));
  else lastListed.clear();
}
