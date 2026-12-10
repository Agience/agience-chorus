// api/workspaces.ts

import type { RemoveResult } from '../utils/removal';
import { get, getList, post, patch } from './api';
import { WORKSPACE_CONTENT_TYPE } from '@/utils/content-type';
import { subscribeEvents, type BusEvent } from './events';
import { completeFromFeed } from './feedArtifact';
import { deleteArtifact, namedCreate, removeFromContainer, updateArtifact } from './artifacts';
import {
  WorkspaceResponse,
  WorkspaceCreate,
  WorkspaceUpdate,
} from './types/workspace';
import { ArtifactResponse, ArtifactCreate, ArtifactUpdate } from './types/artifact';
import { stringifyArtifactContext } from '@/utils/artifactContext';
import { asArtifact, coreBatch, coreListing, coreMove, coreRead, coreRoots, type CoreNode } from './core';

// list all workspaces accessible to the caller, oldest first, from Mantle. Each `name` is the
// title Mantle shows it by. The list takes no Crystal call, so a slow or refused Crystal never
// holds back the tabs or their names (BUG-119); what Crystal adds comes from `workspaceMarks`.
export async function listWorkspaces(): Promise<WorkspaceResponse[]> {
  return coreRoots(WORKSPACE_CONTENT_TYPE) as unknown as Promise<WorkspaceResponse[]>;
}

/** What Crystal adds to a listed workspace: `inbox` on the one the workspace type keeps (each
 *  person's first workspace), with the ops it refuses taken out of its `allowed_actions`, and the
 *  `label_at` / `label_n` that tell apart workspaces listed under the same name. */
export type WorkspaceMark = Pick<WorkspaceResponse, 'inbox' | 'allowed_actions' | 'label_at' | 'label_n'>;
export type WorkspaceMarks = Record<string, WorkspaceMark>;

/** How long the marks are waited for before the list is used without them. A first-time user with
 *  no last tab has nothing selected until then, so this bounds how late the selection lands. */
export const MARKS_WAIT_MS = 1500;

let marksInFlight: Promise<WorkspaceMarks> | null = null;

/** The marks Crystal lays over the workspace list, by id. One read at a time: a call made while
 *  one is in flight shares it, so callers never stack requests to Crystal. Its two calls are made
 *  one after the other, so the second reuses the delegation issued for the first. */
export function workspaceMarks(): Promise<WorkspaceMarks> {
  if (!marksInFlight) {
    marksInFlight = (async () => {
      const ct = encodeURIComponent(WORKSPACE_CONTENT_TYPE);
      const byId: WorkspaceMarks = {};
      for (const row of await getList<WorkspaceResponse>(`/types/visible?content_type=${ct}`)) {
        if (row.inbox) byId[String(row.id)] = { inbox: true, allowed_actions: row.allowed_actions };
      }
      // The labels only tell apart names listed twice: without them the Inbox mark still holds.
      const body = await get<{ marks?: Record<string, WorkspaceMark> }>(`/marks?content_type=${ct}`)
        .catch((err) => { console.warn('marks unavailable; names are listed without them', err); return null; });
      for (const [id, mark] of Object.entries(body?.marks ?? {})) {
        byId[id] = { ...byId[id], label_at: mark.label_at, label_n: mark.label_n };
      }
      return byId;
    })().finally(() => { marksInFlight = null; });
  }
  return marksInFlight;
}

/** `list` with `marks` laid over it by id. Fields are added, never removed; no entry is dropped
 *  or moved. */
export function withWorkspaceMarks(list: WorkspaceResponse[], marks: WorkspaceMarks): WorkspaceResponse[] {
  return list.map((row) => {
    const mark = marks[String(row.id)];
    if (!mark) return row;
    const added = Object.fromEntries(Object.entries(mark).filter(([, v]) => v !== undefined));
    return { ...row, ...added };
  });
}

// get one workspace
export async function getWorkspace(id: string): Promise<WorkspaceResponse> {
  return coreRead(id) as unknown as Promise<WorkspaceResponse>;
}

// create new workspace
export async function createWorkspace(
  input: WorkspaceCreate
): Promise<WorkspaceResponse> {
  // The title is content and lives in the context. A blank name is sent blank: Crystal names it.
  const title = input.name.trim();
  return namedCreate<WorkspaceResponse>({
    ...input, name: title, content_type: WORKSPACE_CONTENT_TYPE,
    context: stringifyArtifactContext({ content_type: WORKSPACE_CONTENT_TYPE, ...(title ? { title } : {}) }),
  });
}

// update name/description (and, with them, the context that holds the title)
export async function updateWorkspace(
  id: string,
  input: WorkspaceUpdate
): Promise<WorkspaceResponse> {
  return updateArtifact<WorkspaceResponse>(id, input);
}

// list artifacts in workspace
export async function listWorkspaceArtifacts(
  workspaceId: string
): Promise<{ items: ArtifactResponse[]; order_version?: number }> {
  return coreListing(workspaceId);
}

// add an artifact
export function addArtifactToWorkspace(
  workspaceId: string,
  input: ArtifactCreate
): Promise<ArtifactResponse> {
  return namedCreate({ container_id: workspaceId, ...input });
}

// update an artifact
export function updateWorkspaceArtifact(
  _workspaceId: string,
  artifactId: string,
  input: ArtifactUpdate
): Promise<ArtifactResponse> {
  return updateArtifact(artifactId, input);
}

// delete an artifact
export function deleteWorkspaceArtifact(
  _workspaceId: string,
  artifactId: string
): Promise<void> {
  return deleteArtifact(artifactId);
}

export function removeWorkspaceArtifact(
  workspaceId: string,
  artifactId: string,
): Promise<RemoveResult> {
  return removeFromContainer(workspaceId, artifactId);
}

// batch fetch artifacts across all accessible workspaces
export async function getWorkspaceArtifactsBatchGlobal(
  artifactIds: string[]
): Promise<ArtifactResponse[]> {
  return coreBatch(artifactIds);
}

// move artifact between workspaces
export async function moveArtifactToWorkspace(
  _sourceWorkspaceId: string,
  artifactId: string,
  targetWorkspaceId: string
): Promise<ArtifactResponse> {
  return post(`/artifacts/${artifactId}/op/move`, { target_container_id: targetWorkspaceId });
}


/** The core moves `ids`, in that order, to sit just before `beforeId` (last when it is null). */
export async function moveWorkspaceArtifacts(
  workspaceId: string,
  ids: string[],
  beforeId: string | null,
  version?: number
): Promise<{ ok: boolean; version: number }> {
  const result = await coreMove(workspaceId, ids, beforeId, version);
  return { ok: true, version: result.order_version };
}

// Upload operations
import type {
  UploadInitiateRequest,
  UploadInitiateResponse,
  UploadStatusUpdateRequest,
} from './types/upload';

const coreNode = (id: string) => `/core/nodes/${encodeURIComponent(id)}`;

/** Make a file's artifact in the workspace on Mantle's /core, its upload pending; the answer
 *  names where its bytes go. */
export async function initiateUpload(
  workspaceId: string,
  input: UploadInitiateRequest
): Promise<UploadInitiateResponse> {
  const out = await post<Omit<UploadInitiateResponse, 'artifact'> & { artifact: CoreNode }>(
    `${coreNode(workspaceId)}/uploads`, input);
  return { ...out, artifact: asArtifact(out.artifact) as unknown as Record<string, unknown> };
}

/** Record an upload's state on /core; progress alone is kept on this page only. */
export async function updateUploadStatus(
  _workspaceId: string,
  uploadId: string,
  input: UploadStatusUpdateRequest
): Promise<ArtifactResponse> {
  return asArtifact(await patch<CoreNode>(`${coreNode(uploadId)}/upload`,
    { status: input.status, progress: input.progress }));
}


/** Where an artifact's file is read from: a path on Mantle, never a signed link. */
export function getArtifactContentUrl(
  _workspaceId: string,
  artifactId: string,
): Promise<{ url: string; expires_in: number | null; filename?: string }> {
  return get(`${coreNode(artifactId)}/content-url`);
}


// === Workspace Change Events (SSE) ===

export type InvokeEventPayload = {
  artifact_id?: string;
  container_id?: string;
  content_type?: string;
  op?: string;
  phase?: string;
  actor_id?: string;
  ts?: number;
  result?: unknown;
  error?: { type: string; message: string };
};

export type WorkspaceEventHandlers = {
  onArtifactCreated?: (artifact: ArtifactResponse) => void;
  onArtifactUpdated?: (artifact: ArtifactResponse) => void;
  onArtifactDeleted?: (artifactId: string) => void;
  onUploadComplete?: (artifact: ArtifactResponse) => void;
  onWorkspaceRefreshed?: () => void;
  // Operation lifecycle events, fired by the operation dispatcher's emit envelope around every invoke.
  onInvokeStarted?: (payload: InvokeEventPayload) => void;
  onInvokeCompleted?: (payload: InvokeEventPayload) => void;
  onInvokeFailed?: (payload: InvokeEventPayload) => void;
};

/**
 * Call `onChange` with an item's id each time a grant on it is applied at Mantle. Mantle delivers
 * the event only where the item can now be read, so a claimed invitation reaches the person it
 * was for. Returns the cleanup function.
 */
export function subscribeAccessChanges(onChange: (artifactId: string) => void): () => void {
  return subscribeEvents({ event_names: ['access.changed'] }, (evt: BusEvent) => {
    const id = (evt.payload as { artifact_id?: string } | undefined)?.artifact_id;
    if (id) onChange(id);
  });
}

/**
 * Subscribe to real-time workspace change events via the unified /events
 * WebSocket. Thin adapter over `subscribeEvents` in api/events.ts that
 * translates `BusEvent` messages into a per-event handler-callback shape.
 *
 * Returns a cleanup function — call it to tear down the subscription (use
 * as a useEffect return value).
 */
export function subscribeWorkspaceEvents(
  workspaceId: string,
  handlers: WorkspaceEventHandlers,
): () => void {
  return subscribeEvents(
    {
      container_id: workspaceId,
      event_names: [
        'artifact.created',
        'artifact.updated',
        'artifact.deleted',
        'upload.complete',
        'workspace.refreshed',
        'artifact.invoke.started',
        'artifact.invoke.completed',
        'artifact.invoke.failed',
      ],
    },
    (evt: BusEvent) => {
      const payload = evt.payload || {};
      switch (evt.event) {
        case 'artifact.created': {
          const a = (payload as { artifact?: ArtifactResponse }).artifact;
          if (a) void completeFromFeed(a).then((full) => handlers.onArtifactCreated?.(full));
          return;
        }
        case 'artifact.updated': {
          const a = (payload as { artifact?: ArtifactResponse }).artifact;
          if (a) void completeFromFeed(a).then((full) => handlers.onArtifactUpdated?.(full));
          return;
        }
        case 'artifact.deleted': {
          const id = (payload as { artifact_id?: string }).artifact_id;
          if (id) handlers.onArtifactDeleted?.(id);
          return;
        }
        case 'upload.complete': {
          const a = (payload as { artifact?: ArtifactResponse }).artifact;
          if (a) {
            void completeFromFeed(a).then((full) => {
              handlers.onUploadComplete?.(full);
              handlers.onArtifactUpdated?.(full);
            });
          }
          return;
        }
        case 'workspace.refreshed':
          handlers.onWorkspaceRefreshed?.();
          return;
        case 'artifact.invoke.started':
          handlers.onInvokeStarted?.(payload as unknown as InvokeEventPayload);
          return;
        case 'artifact.invoke.completed':
          handlers.onInvokeCompleted?.(payload as unknown as InvokeEventPayload);
          return;
        case 'artifact.invoke.failed':
          handlers.onInvokeFailed?.(payload as unknown as InvokeEventPayload);
          return;
      }
    },
  );
}
