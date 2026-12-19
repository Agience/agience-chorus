// Dropping artifacts on an artifact: Crystal keeps those its type accepts and runs the op the
// type declares with them.
import { post } from './api';

export interface DropResult {
  accepted: string[];
  refused: string[];
  /** Why each refused id was not taken, when the server says: one line per id. */
  failed?: { artifact_id: string; detail: string }[];
  accepts?: string[];
  result?: unknown;
}

/** Drops `ids` on `artifactId`; answers what was accepted and refused. */
export function dropOn(artifactId: string, ids: string[], workspaceId?: string): Promise<DropResult> {
  return post<DropResult>(`/artifacts/${encodeURIComponent(artifactId)}/op/drop`, {
    ids,
    ...(workspaceId ? { workspace_id: workspaceId } : {}),
  });
}

/** An artifact that takes another as a drop: one of that artifact's operators. */
export interface Operator {
  id: string;
  title: string;
  content_type: string;
  /** What its drop zone says. */
  label: string;
}

/** `artifactId`'s operators: what, in the collections holding it, takes it as a drop and the
 *  person may invoke. Running one is `dropOn(operator.id, [artifactId])`. */
export async function operatorsOf(artifactId: string): Promise<Operator[]> {
  const r = await post<{ operators?: Operator[] }>(`/artifacts/${encodeURIComponent(artifactId)}/op/operators`, {});
  return r?.operators ?? [];
}
