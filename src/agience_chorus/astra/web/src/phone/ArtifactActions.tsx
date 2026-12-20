/**
 * An artifact's actions on the phone, wherever it is drawn: its type's primary action when Mantle lets
 * the person invoke it, Share, and More, a sheet of the actions the desktop's menu offers that the phone
 * carries out (Assign to collections opens the desktop's collection picker) and the artifact's
 * operators. The artifact screen draws them as its bar; an Inbox item draws them compact, so the
 * person acts on it in place. Nothing here is written for one type.
 */
import { useContext, useEffect, useState } from 'react';

import { cardActions } from '@/api/artifactActions';
import { updateArtifact } from '@/api/artifacts';
import { dropOn, operatorsOf, type Operator } from '@/api/drops';
import { PRIMARY_OPS } from '@/api/primaryOps';
import { RunNotConfirmed } from '@/api/runNow';
import { ConfirmContext } from '@/context/dialog/ConfirmContext';
import { allows } from '@/utils/artifact-permissions';
import { copyId } from '@/utils/copyId';
import { CollectionPicker } from '@/components/modals/CollectionPicker';
import { assignCollections } from '@/components/common/assignCollections';
import { assignPicker } from '@/components/common/assignToCollections';
import { getContentType } from '../registry/content-types';
import { artifactTitle } from '../utils/artifactContext';
import type { Artifact } from '../context/workspace/workspace.types';
import { PHONE } from './TabBar';
import MoreSheet from './MoreSheet';
import ShareSheet from './ShareSheet';
import RemindSheet from './RemindSheet';
import { AuthContext } from '../context/auth/AuthContext';
import { WorkspacesContext } from '../context/workspaces/WorkspacesContext';
import { inboxWorkspaceId } from '../utils/inbox';

/** The actions of the desktop's menu the phone carries out. */
const PHONE_TAKES = ['assign-collections', 'share', 'remind', 'copy-id', 'archive', 'restore'];

const BAR = 'flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-[14px] border text-base font-semibold disabled:opacity-50';
const SMALL = 'min-h-[44px] rounded-xl px-3 text-[15px] font-semibold disabled:opacity-50';

/** `artifact`'s actions. `onSaid` reports what one did; `onGone` is called when one moved it away
 * (archived or restored). `compact` draws them as a row of small buttons for a list item. */
export default function ArtifactActions({ artifact, onSaid, onGone, compact = false }: {
  artifact: Artifact; onSaid: (said: string) => void; onGone: () => void; compact?: boolean;
}) {
  const type = getContentType(artifact);
  const dialog = useContext(ConfirmContext);
  const [sharing, setSharing] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [assigning, setAssigning] = useState(false);
  // Read without requiring the providers: where none is mounted, no reminder is offered.
  const user = useContext(AuthContext)?.user;
  const inboxId = inboxWorkspaceId(useContext(WorkspacesContext)?.workspaces ?? []);
  const [more, setMore] = useState(false);
  const [running, setRunning] = useState(false);
  const [operators, setOperators] = useState<Operator[]>([]);
  const title = artifactTitle(artifact) || artifact.name || 'Untitled';
  const id = artifact.id ? String(artifact.id) : '';
  useEffect(() => {
    if (!more || !id) return;
    let live = true;
    operatorsOf(id).then((ops) => { if (live) setOperators(ops); }, () => { if (live) setOperators([]); });
    return () => { live = false; };
  }, [more, id]);
  if (!id) return null;
  const primary = type.primary && PRIMARY_OPS[type.primary.op] && dialog && allows(artifact, 'invoke') ? type.primary : null;

  const runPrimary = async () => {
    if (!primary || !dialog) return;
    setRunning(true);
    onSaid('');
    try {
      const result = await PRIMARY_OPS[primary.op](artifact, dialog);
      onSaid(result?.isError ? (result.content?.[0]?.text || 'It did not run.') : 'Done.');
    } catch (e) {
      if (!(e instanceof RunNotConfirmed)) onSaid(e instanceof Error && e.message ? e.message : 'It did not run.');
    } finally {
      setRunning(false);
    }
  };

  const runOperator = async (operator: Operator) => {
    setMore(false);
    onSaid('');
    try {
      const out = await dropOn(operator.id, [id]);
      onSaid(out.accepted.length ? `${operator.title || 'It'} has it.` : `${operator.title || 'It'} did not take it.`);
    } catch (e) {
      onSaid(e instanceof Error && e.message ? e.message : 'It did not run.');
    }
  };

  const act = async (action: string) => {
    setMore(false);
    if (action === 'share') setSharing(true);
    else if (action === 'assign-collections') setAssigning(true);
    else if (action === 'remind') setReminding(true);
    else if (action === 'copy-id') await copyId(id);
    else if (action === 'archive' || action === 'restore') {
      await updateArtifact(id, { state: action === 'archive' ? 'archived' : 'live' });
      onGone();
    }
  };

  const lead = primary ? { borderColor: PHONE.accent, background: PHONE.accent, color: '#fff' } : undefined;
  return (
    <>
      {compact ? (
        <div className="flex gap-1">
          {primary && (
            <button type="button" onClick={() => void runPrimary()} disabled={running} className={SMALL} style={{ color: PHONE.accent }}
                    aria-label={`${primary.label}: ${title}`}>{running ? 'Running…' : primary.label}</button>
          )}
          <button type="button" onClick={() => setSharing(true)} className={SMALL} style={{ color: PHONE.muted }}
                  aria-label={`Share ${title}`}>Share</button>
          <button type="button" onClick={() => setMore(true)} className={SMALL} style={{ color: PHONE.muted }}
                  aria-label={`More for ${title}`}>More</button>
        </div>
      ) : (
        <div className="flex gap-2.5 border-t bg-white px-4 pt-2.5" style={{ borderColor: PHONE.line, paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
          {primary && (
            <button type="button" onClick={() => void runPrimary()} disabled={running} className={BAR} style={lead}>
              {running ? 'Running…' : primary.label}
            </button>
          )}
          <button type="button" onClick={() => setSharing(true)} className={BAR}
                  style={primary ? { borderColor: PHONE.line, color: PHONE.ink } : { borderColor: PHONE.ink, background: PHONE.ink, color: '#fff' }}>
            Share
          </button>
          <button type="button" onClick={() => setMore(true)} className={BAR} style={{ borderColor: PHONE.line, color: PHONE.ink }}>
            More
          </button>
        </div>
      )}
      {sharing && <ShareSheet artifactId={id} onClose={() => setSharing(false)} />}
      {assigning && (
        <CollectionPicker open multiple onClose={() => setAssigning(false)} {...assignPicker(1)}
                          selectedCollectionIds={artifact.container_ids ?? []}
                          onSelect={(picked) => void assignCollections(id, artifact.container_ids ?? [], picked)} />
      )}
      {reminding && user?.id && inboxId && (
        <RemindSheet about={id} title={title} person={String(user.id)} inboxId={inboxId}
                     onClose={() => setReminding(false)} onSet={(said) => { setReminding(false); onSaid(said); }} />
      )}
      {more && (
        <MoreSheet title={title} onClose={() => setMore(false)} onAction={(a) => void act(a)}
                   operators={operators} onOperator={(o) => void runOperator(o)}
                   actions={cardActions(artifact, type, { canShare: true, canRemind: Boolean(user?.id && inboxId), takes: PHONE_TAKES })} />
      )}
    </>
  );
}
