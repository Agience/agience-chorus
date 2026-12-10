// api/history.ts — a card's earlier versions, each readable and restorable, on Mantle's /core.

import { get, post } from './api';
import { asArtifact, type CoreNode } from './core';
import type { ArtifactResponse } from './types/artifact';

/** One version on a card's line: the current one, then each earlier one the core kept
 *  (`GET /core/nodes/{id}/versions`), newest first. Only a card the caller reads has any. */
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

/** An earlier version as `/core` lists it. */
interface CoreVersion {
  version: string;
  updated_at: number;
  title: string | null;
}

const node = (id: string) => `/core/nodes/${encodeURIComponent(id)}`;

function iso(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

export async function listVersions(artifactId: string): Promise<VersionsPage> {
  const [now, earlier] = await Promise.all([
    get<CoreNode>(node(artifactId)),
    get<{ items: CoreVersion[] }>(`${node(artifactId)}/versions`),
  ]);
  const older = earlier.items ?? [];
  const title = (ctx: Record<string, unknown> | undefined) => (typeof ctx?.title === 'string' ? ctx.title : null);
  const items: VersionSummary[] = [
    { id: now.version ?? '', parent_id: older[0]?.version ?? null, current: true, title: title(now.context),
      modified_time: iso(now.updated_at), modified_by: null },
    ...older.map((v, i) => ({ id: v.version, parent_id: older[i + 1]?.version ?? null, current: false,
                              title: v.title, modified_time: iso(v.updated_at), modified_by: null })),
  ];
  return { artifact_id: artifactId, items, total: items.length, has_more: false };
}

/** One version as it was: its content and title. The current one is the card itself. */
export async function getVersion(artifactId: string, versionId: string): Promise<ArtifactResponse> {
  const now = await get<CoreNode>(node(artifactId));
  if (now.version === versionId) return asArtifact(now);
  return asArtifact(await get<CoreNode>(`${node(artifactId)}/versions/${encodeURIComponent(versionId)}`));
}

/** Write a version's content and title as the card's current ones: a new version, nothing lost. */
export async function restoreVersion(artifactId: string, versionId: string): Promise<ArtifactResponse> {
  return asArtifact(await post<CoreNode>(`${node(artifactId)}/versions/${encodeURIComponent(versionId)}/restore`, {}));
}
