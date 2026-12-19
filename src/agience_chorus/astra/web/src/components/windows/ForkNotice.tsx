import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { listForks, settleFork, type Fork } from '@/api/forks';
import { announceArtifactChange } from '@/constants/strings';
import { useCurrentUserId } from '@/hooks/useCurrentUserId';
import { useWorkspace } from '@/hooks/useWorkspace';
import type { Artifact } from '@/context/workspace/workspace.types';
import { safeParseArtifactContext } from '@/utils/artifactContext';
import { errorDetail } from '@/utils/errorDetail';
import { formatDayTime } from '@/utils/dates';

/**
 * An artifact edited in two places at once: another shard wrote a version over the same one this
 * shard did (`GET /artifacts/{id}/forks`). The notice says who wrote it and when, shows both versions
 * side by side, and settles the fork with the version kept or a merge written here
 * (`POST /artifacts/{id}/forks/settle`), which names both as its parents.
 */
export function ForkNotice({ artifact }: { artifact: Artifact }) {
  const userId = useCurrentUserId();
  const { isEditable, patchArtifactLocally } = useWorkspace();
  const id = String(artifact.id ?? '');
  const [forks, setForks] = useState<Fork[]>([]);
  const [open, setOpen] = useState(false);
  const [merging, setMerging] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    let cancelled = false;
    listForks(id)
      .then((found) => { if (!cancelled) setForks(found); })
      .catch(() => { if (!cancelled) setForks([]); });
    return () => { cancelled = true; };
  }, [id]);

  useEffect(() => load(), [load, artifact.modified_time]);

  const fork = forks[0];
  if (!fork) return null;

  const mine = { title: titleOf(artifact.context), content: String(artifact.content ?? '') };
  const theirs = { title: titleOf(fork.context), content: String(fork.content ?? '') };
  const who = fork.by && userId && fork.by === userId ? 'You' : fork.by ? `Someone else (${fork.by.slice(0, 8)})` : 'Someone';
  const when = fork.at ? formatDayTime(new Date(fork.at)) : '';

  const settle = async (changes: { content?: string; context?: Record<string, unknown> }, said: string) => {
    setBusy(true);
    try {
      const updated = await settleFork(id, fork, changes);
      patchArtifactLocally({ ...updated, id } as Partial<Artifact>);
      announceArtifactChange({ ...(updated as unknown as Record<string, unknown>), id });
      toast(said, { description: 'Both versions are kept in its history.' });
      setOpen(false);
      setMerging(null);
      load();
    } catch (err) {
      toast.error('Could not settle the two versions', {
        description: errorDetail(err, err instanceof Error ? err.message : 'Unknown error'),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-b bg-amber-50 text-amber-900 text-xs" data-testid="fork-notice">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5">
        <span>
          Edited in two places: {who} also wrote a version{when ? ` on ${when}` : ''}.
          {forks.length > 1 ? ` ${forks.length - 1} more to settle after this one.` : ''}
        </span>
        <button
          type="button"
          aria-expanded={open}
          className="px-2 py-0.5 rounded border border-amber-200 bg-white hover:bg-amber-100"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => { setOpen((o) => !o); setMerging(null); }}
        >
          {open ? 'Close' : 'Compare'}
        </button>
      </div>
      {open && (
        <div className="px-3 pb-3 space-y-2" onPointerDown={(e) => e.stopPropagation()}>
          <div className="grid grid-cols-2 gap-2">
            <Side label="This version" testId="fork-mine" {...mine} />
            <Side label={`${who === 'You' ? 'Your other' : 'Their'} version`} testId="fork-theirs" {...theirs} />
          </div>
          {isEditable(artifact) && merging === null && (
            <div className="flex flex-wrap gap-2">
              <Action disabled={busy} onClick={() => { void settle({}, 'Kept this version'); }}>Keep this version</Action>
              <Action disabled={busy} onClick={() => {
                void settle({ content: theirs.content, ...(fork.context ? { context: fork.context } : {}) }, 'Kept the other version');
              }}>Keep the other version</Action>
              <Action disabled={busy} onClick={() => setMerging(mine.content)}>Merge them</Action>
            </div>
          )}
          {isEditable(artifact) && merging !== null && (
            <div className="space-y-2">
              <label className="block text-[11px] font-medium" htmlFor={`merge-${id}`}>The merged text</label>
              <textarea
                id={`merge-${id}`}
                value={merging}
                onChange={(e) => setMerging(e.target.value)}
                rows={8}
                className="w-full rounded border border-amber-200 bg-white p-2 font-sans text-xs text-gray-800"
              />
              <div className="flex gap-2">
                <Action disabled={busy} onClick={() => { void settle({ content: merging }, 'Saved the merge'); }}>Save the merge</Action>
                <Action disabled={busy} onClick={() => setMerging(null)}>Cancel</Action>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Side({ label, title, content, testId }: { label: string; title: string; content: string; testId: string }) {
  return (
    <section className="rounded border border-amber-200 bg-white p-2 min-w-0" data-testid={testId}>
      <div className="text-[10px] uppercase tracking-wide text-amber-700">{label}</div>
      <div className="text-sm font-semibold text-gray-900 truncate">{title || 'Untitled'}</div>
      <pre className="whitespace-pre-wrap text-xs text-gray-700 max-h-48 overflow-y-auto font-sans">{content}</pre>
    </section>
  );
}

function Action({ children, disabled, onClick }: { children: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="px-3 py-1.5 text-xs font-medium text-white bg-gray-900 rounded hover:bg-gray-800 disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function titleOf(context: unknown): string {
  const title = safeParseArtifactContext(context).title;
  return typeof title === 'string' ? title : '';
}
