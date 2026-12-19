// api/forks.ts — an artifact's forks: versions written apart from this one and not yet settled.

import { get, post } from './api';
import type { ArtifactResponse } from './types/artifact';

/** One version another shard wrote over the same parent, as `GET /artifacts/{id}/forks` lists it. */
export interface Fork {
  origin: string;
  seq: number;
  parent: unknown[] | null;
  by: string | null;
  at: string | null;
  context: Record<string, unknown> | null;
  content: string | null;
}

const forks = (id: string) => `/artifacts/${encodeURIComponent(id)}/forks`;

export async function listForks(artifactId: string): Promise<Fork[]> {
  const page = await get<{ artifact_id: string; forks: Fork[] }>(forks(artifactId));
  return page.forks ?? [];
}

/** Settle the fork `origin`/`seq` with a version naming both: the current one with `content` and
 *  `context` as given, the current ones where absent. */
export async function settleFork(
  artifactId: string,
  fork: Pick<Fork, 'origin' | 'seq'>,
  changes: { content?: string; context?: Record<string, unknown> } = {},
): Promise<ArtifactResponse> {
  return post<ArtifactResponse>(`${forks(artifactId)}/settle`, { origin: fork.origin, seq: fork.seq, ...changes });
}
