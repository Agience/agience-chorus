// A container's members, as Mantle lists them: one read when the container opens, kept current by
// the container's server events and the app's own change announcements.
//
// Only the latest read for the open container is applied. An answer that arrives after the id has
// changed, after a newer read has started, or after the component has gone is dropped, so a slow
// answer for one container never replaces another's members.
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { listCollectionArtifacts, subscribeCollectionEvents } from '../api/collections';
import type { Artifact } from '@/context/workspace/workspace.types';
import { ARTIFACT_CHANGED_EVENT, MEMBERSHIP_CHANGED_EVENT, changeOf, containerOf } from '@/constants/strings';
import { errorDetail } from '@/utils/errorDetail';
import { withoutKey } from '@/display-state/lists';

export const MEMBERS_LOAD_ERROR = 'Could not load the artifacts here.';

export interface ContainerMembers {
  /** The members as last read, with any local changes applied. */
  members: Artifact[];
  /** Applies a local change to the members (an optimistic removal, a patch), until the next read. */
  setMembers: Dispatch<SetStateAction<Artifact[]>>;
  /** True while a read is on its way. */
  loading: boolean;
  /** Why the last read failed, or null. The members are left as they were. */
  error: string | null;
  /** Reads the members again. Resolves when the read is applied, dropped or has failed. */
  reload: () => Promise<void>;
}

const keyOf = (a: { id?: unknown; root_id?: unknown }) => String(a.root_id ?? a.id);

export function useContainerMembers(containerId: string | null | undefined): ContainerMembers {
  const id = containerId ?? '';
  const [members, setMembers] = useState<Artifact[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const membersRef = useRef<Artifact[]>(members);
  membersRef.current = members;
  // The open container, the number of the latest read, and whether the component is still there.
  const openId = useRef(id);
  const latestRead = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const load = useCallback(async (forId: string): Promise<void> => {
    const mine = ++latestRead.current;
    const current = () => mounted.current && mine === latestRead.current && openId.current === forId;
    setLoading(true);
    try {
      const next = await listCollectionArtifacts(forId);
      if (!current()) return;
      setMembers(next as Artifact[]);
      setError(null);
    } catch (err) {
      if (!current()) return;
      console.error('Failed to load the members:', err);
      setError(errorDetail(err, MEMBERS_LOAD_ERROR));
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  const reload = useCallback((): Promise<void> => {
    return openId.current ? load(openId.current) : Promise.resolve();
  }, [load]);

  // A new container starts empty and is read once. Leaving it drops any read still on its way.
  useEffect(() => {
    openId.current = id;
    setMembers([]);
    setError(null);
    if (!id) {
      setLoading(false);
      return;
    }
    void load(id);
    return () => { latestRead.current += 1; };
  }, [id, load]);

  // One change to an artifact: an archived member leaves, a listed one takes the change, and a live
  // one not listed (a restore, or one just placed here) is read in with the rest. A change that
  // names the containers holding it, none of them this one, is not this container's.
  // `ours`: the change came on this container's own event channel, so a live item it does not list
  // yet belongs here and the members are read again. A change announced elsewhere in the app only
  // updates or drops a member already listed; a new member arrives as a membership announcement or
  // on the container's channel.
  const applyChange = useCallback((artifact: Artifact, ours: boolean) => {
    const aKey = keyOf(artifact);
    const listed = (c: Artifact) => keyOf(c) === aKey || String(c.id) === String(artifact.id);
    if (artifact.state === 'archived') {
      setMembers(prev => withoutKey(prev, listed, true));
      return;
    }
    if (!membersRef.current.some(listed)) {
      if (ours && artifact.state === 'live') void reload();
      return;
    }
    setMembers(prev => prev.map(c => (listed(c) ? { ...c, ...artifact } as Artifact : c)));
  }, [reload]);

  // The container's server events.
  useEffect(() => {
    if (!id) return;
    const unsubscribe = subscribeCollectionEvents(id, {
      onArtifactCreated: (artifact) => {
        setMembers(prev => {
          const key = keyOf(artifact);
          if (prev.some(c => keyOf(c) === key)) return prev;
          return [...prev, artifact as Artifact];
        });
      },
      onArtifactUpdated: (artifact) => { applyChange(artifact as Artifact, true); },
      onArtifactDeleted: (artifactId) => {
        setMembers(prev => withoutKey(prev, c => c.root_id ?? c.id, artifactId));
      },
      onCollectionRefreshed: () => { void reload(); },
    });
    return unsubscribe;
  }, [id, applyChange, reload]);

  // A change saved anywhere in the app, as these members show it.
  useEffect(() => {
    if (!id) return;
    const onChange = (e: Event) => {
      const change = changeOf(e);
      if (change) applyChange(change as unknown as Artifact, false);
    };
    window.addEventListener(ARTIFACT_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(ARTIFACT_CHANGED_EVENT, onChange);
  }, [id, applyChange]);

  // A membership saved anywhere in the app that names this container: the members are read again.
  useEffect(() => {
    if (!id) return;
    const onMembership = (e: Event) => { if (containerOf(e) === id) void reload(); };
    window.addEventListener(MEMBERSHIP_CHANGED_EVENT, onMembership);
    return () => window.removeEventListener(MEMBERSHIP_CHANGED_EVENT, onMembership);
  }, [id, reload]);

  return { members, setMembers, loading, error, reload };
}
