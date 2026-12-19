import { v5 as uuidv5 } from 'uuid';

/** The ids Mantle may give a person's own card (`user_provisioning.own_card_id`), the one it uses
 *  where an older directory card holds the first id, then the first. */
export function ownCardIds(userId: string): string[] {
  return [`agience://person/${userId}/own`, `agience://person/${userId}`].map((n) => uuidv5(n, uuidv5.URL));
}
