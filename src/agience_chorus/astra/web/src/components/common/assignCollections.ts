// components/common/assignCollections.ts
import { toast } from 'sonner';
import { changeMemberships } from '../../api/collections';
import { announceMembershipChange } from '@/constants/strings';
import { notIn, unique } from '@/display-state/lists';
import { errorDetail } from '../../utils/errorDetail';

/**
 * Move one artifact from the collections it is in (`current`) to those picked (`picked`), in one
 * membership call. Only the collections that differ are named, so a workspace or any other
 * container the picker does not show keeps the artifact. A refused change is shown and the rest
 * are made; nothing here throws, so a caller saving other edits saves them either way. Every
 * collection named is told to list its members again. Returns whether every change was made.
 */
export async function assignCollections(artifactId: string, current: string[], picked: string[]): Promise<boolean> {
  const add = notIn(picked, current);
  const remove = notIn(current, picked);
  if (!add.length && !remove.length) return true;
  let ok = true;
  try {
    const { failed } = await changeMemberships([artifactId], { add, remove });
    if (failed.length) {
      ok = false;
      toast.error('Could not change every collection', { description: failed[0].detail });
    }
  } catch (err) {
    ok = false;
    toast.error('Could not change the collections', { description: errorDetail(err, 'The collections were not changed') });
  }
  for (const container_id of unique([...add, ...remove])) announceMembershipChange({ container_id });
  return ok;
}
