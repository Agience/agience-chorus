// utils/importAll.ts
import { addToContainer } from '../api/artifacts';

/**
 * Link each id into the container, one at a time so the dropped order holds. Each lands just
 * before `beforeId` when given. A failed link does not stop the rest; the ids that failed are
 * returned, in order.
 */
export async function importAll(containerId: string, ids: string[], beforeId?: string): Promise<string[]> {
  const failed: string[] = [];
  for (const id of ids) {
    try {
      await addToContainer(containerId, id, beforeId);
    } catch {
      failed.push(id);
    }
  }
  return failed;
}

/** The message shown when `failed` of `total` artifacts were not added. */
export function notAddedMessage(failed: number, total: number): string {
  return `${failed} of ${total} not added`;
}
