// utils/dropRefusal.ts
import type { DropResult } from '@/api/drops';

/** What a refusal says when the server gives no reason: Crystal refuses an id it cannot read with
 *  this drop, or one whose type the card does not take. */
export const DROP_REFUSAL_FALLBACK =
  'It could not be read with this drop, or this card does not take its type.';

/** Why the refused ids were not taken, in words: the server's reasons, each said once, or
 *  `DROP_REFUSAL_FALLBACK` when it gave none. */
export function refusalReasons(got: DropResult): string {
  const reasons: string[] = [];
  for (const f of got.failed ?? []) {
    const line = typeof f?.detail === 'string' ? f.detail.trim() : '';
    if (line && !reasons.includes(line)) reasons.push(line);
  }
  return reasons.length ? reasons.join('; ') : DROP_REFUSAL_FALLBACK;
}
