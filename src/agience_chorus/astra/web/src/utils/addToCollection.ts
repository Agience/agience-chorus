// utils/addToCollection.ts
//
// Artifacts dropped onto a collection join it in one membership call. Mantle makes every change it
// permits and lists each one it refuses; those refusals, or the call failing outright, are shown as
// an error toast here, so a drop handler never throws on them and every artifact is tried.

import { toast } from 'sonner';
import { changeMemberships } from '../api/collections';
import { announceMembershipChange } from '../constants/strings';
import { errorDetail } from './errorDetail';

/**
 * Put `artifactIds` (version or root ids) into `collectionId` with one `changeMemberships` call.
 *
 * Shows an error toast naming Mantle's reason when it refuses any of them, or when the call itself
 * fails; neither is thrown. Answers how many the collection holds afterwards (an artifact it already
 * held counts): Mantle names one refusal per artifact for the one collection asked. 0 when the call
 * failed. When it holds any, the collection's views are told to list their members again.
 */
export async function addArtifactsToCollection(collectionId: string, artifactIds: string[]): Promise<number> {
  if (!collectionId || artifactIds.length === 0) return 0;
  try {
    const { failed } = await changeMemberships(artifactIds, { add: [collectionId] });
    const held = artifactIds.length - failed.length;
    if (failed.length) {
      const title = held <= 0
        ? 'Could not add to this collection'
        : `Could not add ${failed.length} of ${artifactIds.length} artifacts to this collection`;
      toast.error(title, { description: failed[0].detail });
    }
    if (held > 0) announceMembershipChange({ container_id: collectionId });
    return Math.max(held, 0);
  } catch (err) {
    toast.error('Could not add to this collection', { description: errorDetail(err, 'Nothing was added') });
    return 0;
  }
}
