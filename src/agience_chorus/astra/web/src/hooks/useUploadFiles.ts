/**
 * Files into a workspace: a small text file is stored as the artifact's content, anything else goes
 * through Mantle's upload, which makes the artifact first so it shows at once and fills it as the
 * bytes arrive. The browser's drop and upload button and the phone's Create use this one path.
 */
import { useCallback, useEffect, useRef } from 'react';
import { toast } from 'sonner';

import { mantleUrl } from '../api/api';
import { initiateUpload, updateUploadStatus } from '../api/workspaces';
import type { ArtifactCreate } from '../api/types/artifact';
import type { Artifact } from '../context/workspace/workspace.types';
import { markUploadFailed, uploadErrorText, uploadWithProgress, withUploadProgress } from '../utils/upload';
import { useWorkspace } from './useWorkspace';

const INLINE_BYTES_MAX = 128 * 1024; // 128 KiB (~32K tokens, good chunk size for LLM processing)

function isInlineText(file: File): boolean {
  if (file.size > INLINE_BYTES_MAX) return false;
  const t = (file.type || "").toLowerCase();
  if (t.startsWith("text/")) return true;
  return ["application/json", "application/xml", "application/x-yaml", "application/javascript", "text/markdown"].includes(t);
}

/** `uploadFilesAt(files, index)` puts `files` into the workspace at `index` and answers the new
 *  artifacts' ids. */
export function useUploadFiles(workspaceId: string | null | undefined) {
  const { artifacts, createArtifact, addArtifact, addExistingArtifact, patchArtifactLocally } = useWorkspace();
  const latestArtifactsRef = useRef(artifacts);
  useEffect(() => { latestArtifactsRef.current = artifacts; }, [artifacts]);

  return useCallback(async (files: File[], insertIndex: number): Promise<string[]> => {
    if (!workspaceId || !files.length) return [];
    
    const newArtifactIds: string[] = [];
    
    // Phase 1: Initiate all uploads and create all artifacts immediately (shows all artifacts at once)
    const uploadTasks: Array<{
      file: File;
      artifactId: string;
      mode: 'inline' | 'put';
      url?: string;
    }> = [];
    
    for (let i = 0; i < files.length; i++) {
      const file = files[i];

      // Small text files: store content directly in artifact (no S3)
      if (isInlineText(file)) {
        const text = await file.text();
        const inlineCtx = {
                filename: file.name,
                mime: file.type || "text/plain",
                content_type: file.type || "text/plain",
                size: file.size,
                processing: { strategy: "deterministic", status: "ready" },
              };
        // Typed as the file, like an upload Mantle stores (`initiate_upload`): the type is what it
        // renders as and what a `type:` filter matches. 2026-10-23, a tester: an uploaded Markdown
        // file showed as a generic card and `type:text/markdown` did not find it.
        const created: Artifact | ArtifactCreate | null = await (createArtifact
          ? createArtifact({
              context: JSON.stringify(inlineCtx),
              content: text,
              content_type: inlineCtx.content_type,
            }, insertIndex + i)
          : (async () => {
              await addArtifact({
                context: JSON.stringify(inlineCtx),
                content: text
              });
              return null;
            })());
        const artifactId = String((created && 'id' in created ? created.id : undefined) ?? latestArtifactsRef.current[latestArtifactsRef.current.length - 1]?.id);
        if (artifactId) {
          newArtifactIds.push(artifactId);
          uploadTasks.push({ file, artifactId, mode: 'inline' });
        }
      } else {
        // Large or binary files: upload to S3, backend creates artifact
        // Mantle places it just before the member at the target index.
        const targetIndex = insertIndex + i;
        const beforeId = latestArtifactsRef.current[targetIndex]?.id;

        // One file refused does not stop the batch: it is said on screen, by name, and the
        // rest of the files go on.
        let init: Awaited<ReturnType<typeof initiateUpload>>;
        try {
          init = await initiateUpload(workspaceId, {
            filename: file.name,
            content_type: file.type || "application/octet-stream",
            size: file.size,
            ...(beforeId ? { before_id: String(beforeId) } : {}),
          });
        } catch (err) {
          toast.error(`Upload failed: ${file.name}`, { description: uploadErrorText(err) });
          continue;
        }
        const artifactId = init.upload_id;
        newArtifactIds.push(artifactId);

        // Add the artifact to local state immediately so it appears during upload
        addExistingArtifact(init.artifact as unknown as Artifact);

        // Queue upload task for phase 2
        // ⛔ `proxied` IS THE ONLY MODE THE PLATFORM RETURNS, AND THIS BRANCH USED TO REJECT IT.
        // `workspace_service.initiate_upload` sets it unconditionally — Mantle envelope-encrypts
        // on the byte path, so no presigned-URL mode exists to branch to. Against `"put"` and
        // `"multipart"` every upload fell to the throw below and the user was told to contact
        // support. Measured against a live node 2026-09-13.
        //
        // ⚠ `init.url` IS RELATIVE TO MANTLE (`/artifacts/{id}/content`). Handed to XHR unresolved
        // it addresses this app's own origin, where the SPA fallback answers 200 — an upload that
        // reports success and stores nothing.
        if (init.mode === "proxied" && init.url) {
          uploadTasks.push({ file, artifactId, mode: 'put', url: mantleUrl(init.url) });
        } else {
          toast.error(`Upload failed: ${file.name}`, {
            description: `Unexpected upload mode: ${init.mode}.`,
          });
          await markUploadFailed(workspaceId, artifactId,
            (init.artifact as { context?: string } | undefined)?.context, patchArtifactLocally);
        }
      }
    }
    
    // Phase 2: Process uploads sequentially (artifacts already visible)
    for (const task of uploadTasks) {
      if (task.mode === 'inline') {
        // Already completed in phase 1
        continue;
      }

      try {
        if (task.mode === 'put' && task.url) {
          // Single PUT for files <= 100MB. `uploadWithProgress` reports progress to the server
          // through PATCH /artifacts/{id}/upload-status; the bar here is updated in local state
          // only, because `upload` is store-owned and a context PATCH carrying it is ignored.
          await uploadWithProgress(workspaceId, task.artifactId, task.url, task.file, (progress) => {
            const ctx = latestArtifactsRef.current.find(c => c.id === task.artifactId)?.context;
            const next = withUploadProgress(ctx, progress);
            if (next) patchArtifactLocally({ id: task.artifactId, context: next });
          });

          // Notify backend that upload is complete; its answer is the finished artifact.
          const completedArtifact = await updateUploadStatus(workspaceId, task.artifactId, { status: "complete" });
          patchArtifactLocally(completedArtifact);
        }
      } catch (err) {
        toast.error(`Upload failed: ${task.file.name}`, { description: uploadErrorText(err) });
        await markUploadFailed(workspaceId, task.artifactId,
          latestArtifactsRef.current.find(c => c.id === task.artifactId)?.context, patchArtifactLocally);
      }
    }
    
    // No need to refresh - artifacts were added to local state during initiation
    // and updated during upload progress and completion
    
    // Mantle placed each artifact where it was dropped
    // No need to reorder after upload

    return newArtifactIds;
  }, [workspaceId, createArtifact, addArtifact, addExistingArtifact, patchArtifactLocally, latestArtifactsRef]);
}
