import { useEffect, useState } from 'react';
import type { Artifact } from '@/context/workspace/workspace.types';
import { useWorkspaces } from '@/hooks/useWorkspaces';
import { needsContentUrl, resolveArtifactContentUrl } from '@/utils/artifactDownload';
import { get } from '@/api/api';

/** The one place a viewer gets a URL for content stored outside the artifact. `needed` says
 * whether it is stored that way; `url` is the URL once read, and `failed` is true when it could
 * not be read, so the viewer shows an error rather than a blank. Mantle answers a path on its own
 * content route, which needs the person's credential: the bytes are read with it and shown from a
 * `blob:` URL, released when the viewer closes or the artifact changes, since an `<img>` or
 * `<video>` sends no credential. An artifact whose own `uri` is already an absolute http(s)
 * address needs none. */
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
    let held: string | undefined;
    resolveArtifactContentUrl(artifact, activeWorkspaceId ?? undefined)
      .then(async (where) => {
        if (!where || /^(https?|blob):/i.test(where)) return where;
        const bytes = await get<Blob>(where, { responseType: 'blob' });
        held = URL.createObjectURL(bytes);
        return held;
      })
      .then((shown) => {
        if (cancelled) return;
        setUrl(shown);
        setFailed(!shown);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      if (held) URL.revokeObjectURL(held);
    };
  }, [activeWorkspaceId, artifact, needed, rawUri]);

  return { needed, url, failed };
}
