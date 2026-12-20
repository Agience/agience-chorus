/**
 * The ops a content type may name as its primary action (`ui.primary.op`), each the one function
 * that runs it on an artifact. A surface leads the artifact's action bar with its type's primary
 * action when Mantle lets the person invoke the artifact, and runs it here.
 */
import type { Artifact } from '@/context/workspace/workspace.types';
import type { ConfirmContextValue } from '@/context/dialog/types';
import { confirmHostedJob, confirmRunNow } from '@/components/common/confirmRun';
import { safeParseArtifactContext } from '@/utils/artifactContext';
import { runWorkflowNow } from './runNow';

type Run = (artifact: Artifact, dialog: ConfirmContextValue) => Promise<{ content?: Array<{ type: string; text?: string }>; isError?: boolean }>;

export const PRIMARY_OPS: Record<string, Run> = {
  // A workflow runs once, now, on the one-run approval at Origin (`runWorkflowNow`).
  run: (artifact, dialog) => runWorkflowNow(String(artifact.id), safeParseArtifactContext(artifact.context) as Record<string, unknown>,
    (titles) => confirmRunNow(dialog, titles), () => confirmHostedJob(dialog)),
};
