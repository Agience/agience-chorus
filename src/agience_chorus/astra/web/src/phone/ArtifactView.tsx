/**
 * An artifact on the phone: full screen, drawn by its type's own viewer (the one the desktop window
 * loads), with Back at the top and its actions (`ArtifactActions`) in a bar in thumb reach. Nothing
 * here is written for one type: the label, colour, viewer and actions all come from the content type
 * registry and Mantle's answer.
 */
import { Suspense, lazy, useMemo, useState } from 'react';

import { getContentType } from '../registry/content-types';
import { defaultFactory } from '../registry/viewer-map';
import { artifactTitle } from '../utils/artifactContext';
import type { Artifact } from '../context/workspace/workspace.types';
import { PHONE } from './TabBar';
import { ago } from './ago';
import ArtifactActions from './ArtifactActions';

export default function ArtifactView({ artifact, place, onBack }: { artifact: Artifact; place: string; onBack: () => void }) {
  const type = getContentType(artifact);
  const [said, setSaid] = useState('');
  const Viewer = useMemo(() => lazy(type.viewer ?? defaultFactory), [type]);
  const title = artifactTitle(artifact) || artifact.name || 'Untitled';

  return (
    <div role="dialog" aria-label={title} className="fixed inset-0 z-50 flex flex-col overflow-x-hidden bg-white" style={{ color: PHONE.ink }}>
      <header className="flex items-center gap-1 px-1.5 pb-1 pt-3.5">
        <button type="button" aria-label="Back" onClick={onBack} className="flex h-11 w-11 items-center justify-center rounded-xl">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div className="min-w-0 flex-1 truncate text-[15px]" style={{ color: PHONE.muted }}>{place}</div>
      </header>
      <div className="flex items-center gap-2 px-5 pt-1">
        <span className="rounded-md px-2 py-0.5 text-xs font-semibold" style={{ background: `${type.color}22`, color: type.color }}>{type.label}</span>
        <span className="text-[13px]" style={{ color: PHONE.muted }}>{ago(artifact.modified_time || artifact.created_time)}</span>
      </div>
      <h1 className="mx-5 mb-3 mt-2.5 text-[26px] font-bold leading-tight break-words">{title}</h1>
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pb-4">
        <Suspense fallback={<p style={{ color: PHONE.muted }}>Opening…</p>}>
          <Viewer artifact={artifact} mode={type.defaultMode} state={type.defaultState} />
        </Suspense>
      </main>
      {said && <p role="status" className="px-5 pb-2 text-[14px]" style={{ color: PHONE.muted }}>{said}</p>}
      <ArtifactActions artifact={artifact} onSaid={setSaid} onGone={onBack} />
    </div>
  );
}
