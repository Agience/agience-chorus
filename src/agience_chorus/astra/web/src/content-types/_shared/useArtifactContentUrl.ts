import { useEffect, useState } from 'react';
import type { Artifact } from '@/context/workspace/workspace.types';
import { useWorkspaces } from '@/hooks/useWorkspaces';
import { needsContentUrl, resolveArtifactContentUrl } from '@/utils/artifactDownload';

/** The one place a viewer gets the signed URL for content stored outside the artifact. `needed`
 * says whether it is stored that way; `url` is the signed URL once read, and `failed` is true
 * when it could not be read, so the viewer shows an error rather than a blank. An artifact whose
 * own `uri` is already an absolute http(s) address needs none. */
export function useArtifactContentUrl(
  artifact: Artifact,
  context: Record<string, unknown>,
  rawUri: string | undefined,
): { needed: boolean; url?: string; failed: boolean } {
  const { activeWorkspaceId } = useWorkspaces();
  const needed = needsContentUrl(context);
  const [url, setUrl] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setUrl(undefined);
    setFailed(false);
    if (!needed || (rawUri && /^https?:\/\//i.test(rawUri))) return;
    let cancelled = false;
    resolveArtifactContentUrl(artifact, activeWorkspaceId ?? undefined)
      .then((signed) => {
        if (cancelled) return;
        setUrl(signed);
        setFailed(!signed);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [activeWorkspaceId, artifact, needed, rawUri]);

  return { needed, url, failed };
}
