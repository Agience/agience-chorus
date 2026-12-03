// The open container's view: Crystal runs the rules its members' types declare on the person's
// choices, and the grid shows what comes back.
//
// The view runs once, a moment after the last of a burst of changes. The members it was read on
// are held: a change they can take (a save to one of them) is merged in, so the view runs again
// with no new read; a member coming, going or changing state reads them again.
import { useCallback, useEffect, useRef, useState } from 'react';
import { readViewMembers, viewOf, withChange, withLive, type ViewChoices, type ViewMembers, type ViewResult } from '../api/collections';
import { ARTIFACT_CHANGED_EVENT, MEMBERSHIP_CHANGED_EVENT, changeOf, containerOf } from '@/constants/strings';

type Update = (m: ViewMembers) => ViewMembers | null;

export const VIEW_SETTLE_MS = 120;

/** The view, and `reload` to read the members again and run it (after a change no event reports). */
export function useContainerView(containerId: string, choices: ViewChoices, held: { id?: string }[]): { view: ViewResult | null; reload: () => void } {
  const [view, setView] = useState<ViewResult | null>(null);
  const run = useRef(0);
  const members = useRef<{ container: string; read: Promise<ViewMembers> } | null>(null);
  const updates = useRef<Update[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const runNow = useCallback(() => {
    const mine = ++run.current;
    const pending = updates.current.splice(0);
    if (!containerId) { members.current = null; setView(null); return; }
    const last = members.current;
    const read = last && last.container === containerId
      ? pending.reduce<Promise<ViewMembers | null>>((p, update) => p.then(m => m && update(m)),
        last.read.catch(() => null)).then(m => m ?? readViewMembers(containerId))
      : readViewMembers(containerId);
    members.current = { container: containerId, read };
    read.then(m => viewOf(containerId, choices, m))
      .then(v => { if (mine === run.current) setView(v); })
      .catch(err => { console.error('Failed to run the view:', err); if (mine === run.current) setView(null); });
  }, [containerId, choices]);

  const schedule = useCallback((update?: Update) => {
    if (update) updates.current.push(update);
    clearTimeout(timer.current);
    timer.current = setTimeout(runNow, VIEW_SETTLE_MS);
  }, [runNow]);

  useEffect(() => () => clearTimeout(timer.current), []);
  // On each change to the held members (a save, an archive, a new artifact) and whenever Mantle
  // reports a membership or an artifact changing.
  useEffect(() => { schedule(m => withLive(m, held)); }, [schedule, held]);
  useEffect(() => {
    if (!containerId) return;
    const onMembership = (e: Event) => { if (containerOf(e) === containerId) schedule(() => null); };
    const onChange = (e: Event) => { const change = changeOf(e); if (change) schedule(m => withChange(m, change)); };
    window.addEventListener(MEMBERSHIP_CHANGED_EVENT, onMembership);
    window.addEventListener(ARTIFACT_CHANGED_EVENT, onChange);
    return () => {
      window.removeEventListener(MEMBERSHIP_CHANGED_EVENT, onMembership);
      window.removeEventListener(ARTIFACT_CHANGED_EVENT, onChange);
    };
  }, [containerId, schedule]);

  const reload = useCallback(() => schedule(() => null), [schedule]);
  return { view, reload };
}
