// Uploading bytes to Mantle.
//
// ⛔ THERE IS ONE UPLOAD PATH, AND IT IS A SINGLE PROXIED PUT. Mantle envelope-encrypts on the
// byte path (`workspace_service.initiate_upload`), so the object store never receives plaintext
// and cannot issue a presigned URL — there is no chunked or direct-to-store mode to fall back to
// while content is encrypted at rest.
//
// ⚠ A CHUNKED PATH LIVED HERE AND COULD NEVER RUN. It fetched a per-part presigned URL from an
// artifact sub-resource no service has ever served, and was reached only when `upload-initiate`
// returned a chunked mode, which it never does.
// Its tests passed throughout by mocking the call — they pinned the shape its author intended,
// not the one the server has. Removed 2026-09-13 with the endpoint measured absent (404).

// Upload utility functions for file handling

import { updateUploadStatus } from '../api/workspaces';
import { mantleTokenFor } from '../auth/mantleToken';
import { getRuntimeConfig } from '../config/runtime';
import type { Artifact } from '../context/workspace/workspace.types';

/** How long a PUT may go without sending a byte before it is given up as failed. */
export const UPLOAD_STALL_MS = 60_000;

/** How long Mantle may take to answer once the last byte is sent: it seals and stores the file. */
export const UPLOAD_ANSWER_MS = 300_000;

/** The words a person is shown for a failed upload: the server's own reason when it gave one. */
export function uploadErrorText(err: unknown): string {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === 'string' && detail) return detail;
  if (err instanceof Error && err.message) return err.message;
  return 'Unknown error';
}

/**
 * Mark an upload failed, on the server and on its card. The card shows the failure even when the
 * server cannot be told, so it never sits at a progress that will not move.
 */
export async function markUploadFailed(
  workspaceId: string,
  uploadId: string,
  context: string | undefined | null,
  patchLocally: (artifact: Partial<Artifact>) => void,
): Promise<void> {
  try {
    const answered = await updateUploadStatus(workspaceId, uploadId, { status: 'failed' });
    if (answered) {
      patchLocally(answered as unknown as Partial<Artifact>);
      return;
    }
  } catch { /* shown on the card below */ }
  const next = withUploadStatus(context, { status: 'failed' });
  if (next) patchLocally({ id: uploadId, context: next });
}

/**
 * An artifact context string with `upload` set to uploading at `progress` (0 to 1), for the
 * optimistic progress bar. `upload` is owned by the store and written only through
 * `PATCH /artifacts/{id}/upload-status`; this value is for local state and is never sent as
 * part of a context. Null when the context is not a JSON object.
 */
export function withUploadProgress(context: string | undefined | null, progress: number): string | null {
  return withUploadStatus(context, { status: 'uploading', progress });
}

/** An artifact context string with `upload` merged with `upload`, for local state only. */
export function withUploadStatus(
  context: string | undefined | null,
  upload: { status: string; progress?: number },
): string | null {
  if (!context) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(context);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const ctx = parsed as Record<string, unknown>;
  const prior = ctx.upload && typeof ctx.upload === 'object' ? (ctx.upload as Record<string, unknown>) : {};
  return JSON.stringify({ ...ctx, upload: { ...prior, ...upload } });
}

/**
 * PUT a file to Mantle, reporting progress to the caller and to the server.
 */
export async function uploadWithProgress(
  workspaceId: string,
  uploadId: string,
  url: string,
  file: File,
  onProgress?: (progress: number) => void
): Promise<void> {
  // Mantle takes the token Origin addresses to it, issued in the person's Origin session
  // (review 23, H1), never the person's own.
  const person = localStorage.getItem("access_token");
  const bearer = person ? await mantleTokenFor(person, getRuntimeConfig().originUri) : null;
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.setRequestHeader("Cache-Control", "private, max-age=31536000, immutable");

    // ⛔ THE BEARER IS REQUIRED NOW, AND IT WAS NOT WHEN THIS WAS WRITTEN. The URL used to be a
    // presigned S3 link that carried its own authorization; it is a Mantle route today, and Mantle
    // answers 401 without a token. This is raw XHR — it does not pass through the axios instance,
    // so the request interceptor that attaches the header never sees it. Measured 2026-09-13: the
    // proxied PUT returned 401 until this was added.
    if (bearer) xhr.setRequestHeader("Authorization", `Bearer ${bearer}`);
    
    // A PUT that sends nothing for `UPLOAD_STALL_MS` is given up, so a card never waits on a
    // request that will not end.
    let stall: ReturnType<typeof setTimeout> | undefined;
    const watch = (allSent = false) => {
      if (stall !== undefined) clearTimeout(stall);
      stall = setTimeout(() => {
        // Rejected first, so the reason is this one and not the abort's.
        reject(new Error(allSent ? "Mantle did not answer the upload" : "the upload stopped sending"));
        xhr.abort();
      }, allSent ? UPLOAD_ANSWER_MS : UPLOAD_STALL_MS);
    };
    const settle = (fn: () => void) => () => {
      if (stall !== undefined) clearTimeout(stall);
      fn();
    };
    xhr.upload.onload = () => watch(true);

    // Send progress updates to backend
    xhr.upload.onprogress = (e) => {
      watch(e.lengthComputable && e.loaded >= e.total);
      if (e.lengthComputable) {
        const progress = e.loaded / e.total;
        
        // Notify callback for local UI updates
        onProgress?.(progress);
        
        // Also send to backend (fire and forget)
        updateUploadStatus(workspaceId, uploadId, {
          status: "uploading",
          progress: progress,
        }).catch(() => {/* ignore progress update failures */});
      }
    };
    
    xhr.onload = settle(() => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`PUT ${xhr.status}`))));
    xhr.onerror = settle(() => reject(new Error("PUT network error")));
    xhr.onabort = settle(() => reject(new Error("the upload was stopped")));
    xhr.send(file);
    watch();
  });
}
