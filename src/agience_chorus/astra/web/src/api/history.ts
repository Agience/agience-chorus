// api/history.ts — a card's earlier versions, each readable and restorable.

import { get, post } from './api';
import type { ArtifactResponse } from './types/artifact';

/** One version on a card's line (`GET /artifacts/{id}/versions`): the current one, then each one it
 *  was made from. Only versions the caller can read are listed. */
export interface VersionSummary {
  id: string;
  parent_id: string | null;
  current: boolean;
  title: string | null;
  modified_time: string | null;
  modified_by: string | null;
}

export interface VersionsPage {
  artifact_id: string;
  items: VersionSummary[];
  total: number | null;
  has_more: boolean;
}

export function listVersions(artifactId: string): Promise<VersionsPage> {
  return get(`/artifacts/${encodeURIComponent(artifactId)}/versions`);
}

/** One version as it was: its content and title. */
export function getVersion(artifactId: string, versionId: string): Promise<ArtifactResponse> {
  return get(`/artifacts/${encodeURIComponent(artifactId)}/versions/${encodeURIComponent(versionId)}`);
}

/** Write a version's content and title as the card's current ones: a new version, nothing lost. */
export function restoreVersion(artifactId: string, versionId: string): Promise<ArtifactResponse> {
  return post(`/artifacts/${encodeURIComponent(artifactId)}/versions/${encodeURIComponent(versionId)}/restore`, {});
}
