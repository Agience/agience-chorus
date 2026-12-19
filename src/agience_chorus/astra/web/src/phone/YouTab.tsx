/**
 * You on the phone: the person's own card, the Person artifact Mantle makes at their first sign-in,
 * shown like every artifact (its type's label and colour, and it opens full screen in its type's
 * viewer), then their workspaces and Sign out. Nothing here is written for one type.
 *
 * The card's id is Mantle's (`user_provisioning.own_card_id`): `agience://person/<id>/own` named as a
 * UUID v5 where an older directory card holds the first id, else `agience://person/<id>`.
 */
import { useEffect, useState } from 'react';

import { getListedArtifact } from '../api/artifacts';
import { deviceEnrolled, enrolThisDevice, pushSupported } from '../api/push';
import { inboxWorkspaceId } from '../utils/inbox';
import { useAuth } from '../hooks/useAuth';
import { useWorkspaces } from '../hooks/useWorkspaces';
import type { Artifact } from '../context/workspace/workspace.types';
import FeedItem from './FeedItem';
import { ownCardIds } from './ownCard';
import { PHONE } from './TabBar';

/** The person's own card, `undefined` while it is read, `null` when none opens. */
function useOwnCard(userId: string | undefined): Artifact | null | undefined {
  const [card, setCard] = useState<Artifact | null | undefined>(undefined);
  useEffect(() => {
    if (!userId) { setCard(null); return; }
    let live = true;
    (async () => {
      for (const id of ownCardIds(userId)) {
        try {
          const found = (await getListedArtifact(id)) as unknown as Artifact;
          if (found?.id) { if (live) setCard(found); return; }
        } catch { /* not this id: the next */ }
      }
      if (live) setCard(null);
    })();
    return () => { live = false; };
  }, [userId]);
  return card;
}

export default function YouTab({ onOpen, onWorkspace }: { onOpen: (a: Artifact) => void; onWorkspace: () => void }) {
  const { user, logout } = useAuth();
  const { workspaces, activeWorkspaceId, setActiveWorkspaceId } = useWorkspaces();
  const card = useOwnCard(user?.id);
  return (
    <>
      <header className="px-4 pb-1 pt-5 text-[22px] font-bold" style={{ color: PHONE.ink }}>You</header>
      <div className="px-4 pb-4 text-[15px]" style={{ color: PHONE.muted }}>
        {user?.name || 'Signed in'}{user?.email ? ` · ${user.email}` : ''}
      </div>
      <section aria-label="Your card" className="px-3 pb-4">
        {card === undefined
          ? <p className="px-2 text-[15px]" style={{ color: PHONE.muted }}>Opening your card…</p>
          : card
            ? <FeedItem artifact={card} onOpen={onOpen} />
            : <p className="px-2 text-[15px]" style={{ color: PHONE.muted }}>Your card is not here yet.</p>}
      </section>
      <section aria-label="Your workspaces" className="px-4 pb-4">
        <div className="pb-2 text-[13px] font-semibold" style={{ color: PHONE.muted }}>Workspaces</div>
        {workspaces.map((w) => (
          <button key={w.id} type="button"
                  onClick={() => { setActiveWorkspaceId(w.id); onWorkspace(); }}
                  aria-current={w.id === activeWorkspaceId ? 'true' : undefined}
                  className="flex min-h-[48px] w-full items-center rounded-xl px-3 text-left text-base"
                  style={{ color: PHONE.ink, fontWeight: w.id === activeWorkspaceId ? 600 : 400,
                           background: w.id === activeWorkspaceId ? '#fff' : 'transparent' }}>
            {w.name || 'Untitled'}
          </button>
        ))}
      </section>
      <NotifyThisDevice inboxId={inboxWorkspaceId(workspaces)} />
      <div className="px-4 pb-6">
        <button type="button" onClick={logout}
                className="flex min-h-[50px] w-full items-center justify-center rounded-[14px] border text-base font-semibold"
                style={{ borderColor: PHONE.line, background: '#fff', color: PHONE.ink }}>
          Sign out
        </button>
      </div>
    </>
  );
}

/** Notify this device: enrols it for push once; a device already enrolled says so. */
function NotifyThisDevice({ inboxId }: { inboxId: string | null }) {
  const [enrolled, setEnrolled] = useState<boolean | undefined>(undefined);
  const [said, setSaid] = useState('');
  useEffect(() => { deviceEnrolled().then(setEnrolled, () => setEnrolled(false)); }, []);
  if (!pushSupported() || !inboxId) return null;
  const enrol = () => enrolThisDevice(inboxId)
    .then(() => { setEnrolled(true); setSaid(''); })
    .catch((e: unknown) => setSaid(e instanceof Error ? e.message : 'This device is not notified.'));
  return (
    <section aria-label="Notifications" className="px-4 pb-4">
      {enrolled
        ? <p className="text-[15px]" style={{ color: PHONE.muted }}>This device is notified of what comes to your Inbox.</p>
        : <button type="button" onClick={enrol} disabled={enrolled === undefined}
                  className="flex min-h-[50px] w-full items-center justify-center rounded-[14px] border text-base font-semibold"
                  style={{ borderColor: PHONE.line, background: '#fff', color: PHONE.ink }}>
            Notify this device
          </button>}
      {said && <p role="status" className="pt-2 text-[13px]" style={{ color: PHONE.muted }}>{said}</p>}
    </section>
  );
}
