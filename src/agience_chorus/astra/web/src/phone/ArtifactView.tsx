/**
 * An artifact on the phone: full screen, drawn by its type's own viewer (the one the desktop window
 * loads), with Back at the top and its actions (`ArtifactActions`) in a bar in thumb reach. Nothing
 * here is written for one type: the label, colour, viewer and actions all come from the content type
 * registry and Mantle's answer. An artifact brought in from a channel (an email, an invite, a review
 * request) carries the link back to it in its context, and the screen offers it. A container (any
 * type the registry marks one) is drawn as its members, each opening in turn.
 */
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';

import { listCollectionArtifacts } from '../api/collections';
import FeedItem from './FeedItem';

import { getContentType } from '../registry/content-types';
import { defaultFactory } from '../registry/viewer-map';
import { artifactTitle, safeParseArtifactContext } from '../utils/artifactContext';
import { badgeColors } from '../utils/type-colors';
import type { Artifact } from '../context/workspace/workspace.types';
import { PHONE } from './TabBar';
import { ago } from './ago';
import ArtifactActions from './ArtifactActions';

/** A container's members, `undefined` while read, `null` when they cannot be read. */
function Members({ id, onOpen }: { id: string; onOpen: (a: Artifact) => void }) {
  const [members, setMembers] = useState<Artifact[] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    listCollectionArtifacts(id).then((m) => { if (live) setMembers(m as unknown as Artifact[]); },
                                     () => { if (live) setMembers(null); });
    return () => { live = false; };
  }, [id]);
  if (members === undefined) return <p style={{ color: PHONE.muted }}>Opening…</p>;
  if (members === null) return <p role="alert">What is in here cannot be read now.</p>;
  if (!members.length) return <p style={{ color: PHONE.muted }}>Nothing is in here yet.</p>;
  return <div className="flex flex-col gap-2">{members.map((m) => <FeedItem key={m.id} artifact={m} onOpen={onOpen} />)}</div>;
}

export default function ArtifactView({ artifact, place, onBack, onOpen }: {
  artifact: Artifact; place: string; onBack: () => void; onOpen?: (a: Artifact) => void;
}) {
  const type = getContentType(artifact);
  const [said, setSaid] = useState('');
  const Viewer = useMemo(() => lazy(type.viewer ?? defaultFactory), [type]);
  const title = artifactTitle(artifact) || artifact.name || 'Untitled';
  const ctx = safeParseArtifactContext(artifact.context) as { url?: unknown };
  const source = typeof ctx.url === 'string' && /^https:\/\//.test(ctx.url) ? ctx.url : '';

  return (
    <div role="dialog" aria-label={title} className="fixed inset-0 z-50 flex flex-col overflow-x-hidden bg-white" style={{ color: PHONE.ink }}>
      <header className="flex items-center gap-1 px-1.5 pb-1 pt-3.5">
        <button type="button" aria-label="Back" onClick={onBack} className="flex h-11 w-11 items-center justify-center rounded-xl">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div className="min-w-0 flex-1 truncate text-[15px]" style={{ color: PHONE.muted }}>{place}</div>
      </header>
      <div className="flex items-center gap-2 px-5 pt-1">
        <span className="rounded-md px-2 py-0.5 text-xs font-semibold" style={badgeColors(type.color)}>{type.label}</span>
        <span className="text-[13px]" style={{ color: PHONE.muted }}>{ago(artifact.modified_time || artifact.created_time)}</span>
      </div>
      <h1 className="mx-5 mb-3 mt-2.5 text-[26px] font-bold leading-tight break-words">{title}</h1>
      {source && (
        <a href={source} target="_blank" rel="noopener noreferrer"
           className="mx-5 mb-3 inline-flex min-h-[44px] items-center text-[15px] font-semibold underline"
           style={{ color: PHONE.ink }}>Open where it came from</a>
      )}
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pb-4">
        {type.isContainer && onOpen && artifact.id
          ? <Members id={artifact.id} onOpen={onOpen} />
          : (
            <Suspense fallback={<p style={{ color: PHONE.muted }}>Opening…</p>}>
              <Viewer artifact={artifact} mode={type.defaultMode} state={type.defaultState} />
            </Suspense>
          )}
      </main>
      {said && <p role="status" className="px-5 pb-2 text-[14px]" style={{ color: PHONE.muted }}>{said}</p>}
      <ArtifactActions artifact={artifact} onSaid={setSaid} onGone={onBack} />
    </div>
  );
}
