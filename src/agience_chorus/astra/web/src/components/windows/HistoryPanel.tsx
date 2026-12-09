import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { listGrants } from '@/api/collections';
import { getVersion, listVersions, restoreVersion, type VersionSummary } from '@/api/history';
import { announceArtifactChange } from '@/constants/strings';
import { useAuth } from '@/hooks/useAuth';
import { useWorkspace } from '@/hooks/useWorkspace';
import type { Artifact } from '@/context/workspace/workspace.types';
import { errorDetail } from '@/utils/errorDetail';
import { formatDayTime } from '@/utils/dates';
import { keyList, unique } from '@/display-state/lists';

type Load<T> = { state: 'loading' } | { state: 'ready'; items: T[] } | { state: 'failed' };

/**
 * A card's history: its earlier versions (`GET /artifacts/{id}/versions`), each readable and
 * restorable. Every content edit keeps the version it replaced; the list shows the ones this person
 * can read, each with who made it.
 */
export function HistoryPanel({ artifact }: { artifact: Artifact }) {
  const { user } = useAuth();
  // Who made each version, by the name the owner gave the grant that reaches them (on this card or
  // a container it is in). Only the owner lists grants, so nobody learns a name they did not give.
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const id = String(artifact.id ?? '');
    const places = [id, ...(artifact.container_ids ?? []), ...(artifact.collection_id ? [artifact.collection_id] : [])];
    Promise.allSettled(unique(keyList(places)).map((r) => listGrants(r)))
      .then((pages) => {
        if (cancelled) return;
        const found: Record<string, string> = {};
        for (const p of pages) {
          if (p.status !== 'fulfilled') continue;
          for (const g of p.value) {
            if (g.grantee_id && g.name && g.state === 'active' && !found[g.grantee_id]) found[g.grantee_id] = g.name;
          }
        }
        setNames(found);
      });
    return () => { cancelled = true; };
  }, [artifact.id]);  // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="h-full flex flex-col" data-testid="history">
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        <VersionsSection artifact={artifact} userId={user?.id} names={names} />
      </div>
    </div>
  );
}

function VersionsSection({ artifact, userId, names }: {
  artifact: Artifact; userId?: string | null; names: Record<string, string>;
}) {
  const { isEditable, patchArtifactLocally } = useWorkspace();
  const id = String(artifact.id ?? '');
  const [versions, setVersions] = useState<Load<VersionSummary>>({ state: 'loading' });
  const [chosen, setChosen] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ title: string; content: string } | 'loading' | 'failed' | null>(null);
  const [restoring, setRestoring] = useState(false);
  // Bumped by Try again, to read the chosen version again.
  const [previewTry, setPreviewTry] = useState(0);

  const load = useCallback(() => {
    let cancelled = false;
    setVersions({ state: 'loading' });
    listVersions(id)
      .then((page) => { if (!cancelled) setVersions({ state: 'ready', items: page.items }); })
      .catch(() => { if (!cancelled) setVersions({ state: 'failed' }); });
    return () => { cancelled = true; };
  }, [id]);

  // Read again whenever the card's content changes, so a save shows here as a new version.
  useEffect(() => load(), [load, artifact.modified_time]);

  useEffect(() => {
    if (!chosen) { setPreview(null); return; }
    let cancelled = false;
    setPreview('loading');
    getVersion(id, chosen)
      .then((v) => {
        if (cancelled) return;
        const ctx = typeof v.context === 'string' ? safeJson(v.context) : (v.context ?? {});
        setPreview({ title: String((ctx as { title?: unknown }).title ?? ''), content: String(v.content ?? '') });
      })
      .catch(() => { if (!cancelled) setPreview('failed'); });
    return () => { cancelled = true; };
  }, [id, chosen, previewTry]);

  const restore = async (version: VersionSummary) => {
    setRestoring(true);
    try {
      const updated = await restoreVersion(id, version.id);
      patchArtifactLocally({ ...updated, id } as Partial<Artifact>);
      announceArtifactChange({ ...(updated as unknown as Record<string, unknown>), id });
      toast(`Restored the version from ${formatTime(version.modified_time ?? '')}`, {
        description: 'It is now the current version. The one it replaced is kept in Versions.',
      });
      setChosen(null);
      load();
    } catch (err) {
      toast.error('Could not restore this version', {
        description: errorDetail(err, err instanceof Error ? err.message : 'Unknown error'),
      });
    } finally {
      setRestoring(false);
    }
  };

  if (versions.state === 'loading') return <div className="text-sm text-gray-400">Loading versions…</div>;
  if (versions.state !== 'ready') return <Failed text="The versions could not be loaded." onRetry={() => { load(); }} />;
  if (versions.items.length <= 1) {
    return <div className="text-sm text-gray-500">No earlier versions yet. Each change to the content or title keeps the one before it.</div>;
  }
  const selected = versions.items.find((v) => v.id === chosen) ?? null;
  return (
    <section data-testid="versions-panel" className="space-y-3">
      <ul className="divide-y divide-gray-100 border border-gray-100 rounded">
        {versions.items.map((v) => (
          <li key={v.id}>
            <button
              type="button"
              onClick={() => setChosen(v.current || v.id === chosen ? null : v.id)}
              disabled={v.current}
              // Chosen is said, not only shaded; the current version is marked as such.
              aria-pressed={v.current ? undefined : v.id === chosen}
              aria-current={v.current ? 'true' : undefined}
              className={`w-full text-left px-3 py-2 text-xs ${v.id === chosen ? 'bg-gray-50' : 'hover:bg-gray-50'} disabled:cursor-default`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-gray-800 truncate">{v.title || 'Untitled'}</span>
                {v.current && <span className="shrink-0 text-[10px] uppercase tracking-wide text-green-700">Current</span>}
              </div>
              <div className="text-gray-500">
                {formatTime(v.modified_time ?? '')}{v.modified_by ? ` · ${person(v.modified_by, userId, names)}` : ''}
              </div>
            </button>
          </li>
        ))}
      </ul>
      {versions.state === 'ready' && selected && (
        <div className="border border-gray-200 rounded p-3 space-y-2" data-testid="version-preview">
          {preview === 'loading' && <div className="text-xs text-gray-400">Loading this version…</div>}
          {preview === 'failed' && <Failed small text="This version could not be loaded." onRetry={() => setPreviewTry((n) => n + 1)} />}
          {preview && typeof preview === 'object' && (
            <>
              <div className="text-sm font-semibold text-gray-900">{preview.title || 'Untitled'}</div>
              <pre className="whitespace-pre-wrap text-xs text-gray-700 max-h-64 overflow-y-auto font-sans">{preview.content}</pre>
            </>
          )}
          {isEditable(artifact) && (
            <button
              type="button"
              disabled={restoring || preview === 'loading' || preview === 'failed'}
              onClick={() => { void restore(selected); }}
              className="px-3 py-1.5 text-xs font-medium text-white bg-gray-900 rounded hover:bg-gray-800 disabled:opacity-50"
            >
              {restoring ? 'Restoring…' : 'Restore this version'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** A read that failed, said in words, with Try again. */
function Failed({ text, onRetry, small }: { text: string; onRetry: () => void; small?: boolean }) {
  return (
    <div role="alert" className={`flex items-center gap-2 ${small ? 'text-xs' : 'text-sm'} text-red-600`}>
      <span>{text}</span>
      <button type="button" onClick={onRetry}
        className="px-2 py-0.5 text-xs font-medium text-gray-800 border border-gray-300 rounded hover:bg-gray-50">
        Try again
      </button>
    </div>
  );
}

function safeJson(text: string): Record<string, unknown> {
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

function person(id: string, userId?: string | null, names: Record<string, string> = {}): string {
  if (userId && id === userId) return 'You';
  const short = (id || '?').slice(0, 8);
  return names[id] ? `${names[id]} (${short})` : `Someone else (${short})`;
}

function formatTime(ts: string | number): string {
  const d = typeof ts === 'number' ? new Date(ts * (ts < 1e12 ? 1000 : 1)) : new Date(ts);
  return formatDayTime(d) || String(ts);
}
