/** One artifact in a phone list: its type's label and colour, when it changed, its title and its description. */
import { getContentType } from '../registry/content-types';
import { badgeColors } from '../utils/type-colors';
import { artifactTitle } from '../utils/artifactContext';
import type { Artifact } from '../context/workspace/workspace.types';
import { PHONE } from './TabBar';
import { ago } from './ago';

export default function FeedItem({ artifact, onOpen }: { artifact: Artifact; onOpen: (a: Artifact) => void }) {
  const type = getContentType(artifact);
  const title = artifactTitle(artifact) || artifact.name || 'Untitled';
  const excerpt = (artifact.description || '').trim();
  return (
    <article className="flex flex-col gap-2 rounded-2xl border px-4 py-3.5" style={{ background: '#fff', borderColor: PHONE.line }}>
      <div className="flex items-center gap-2">
        <span className="rounded-md px-2 py-0.5 text-xs font-semibold"
              style={badgeColors(type.color)}>{type.label}</span>
        <span className="text-[13px]" style={{ color: PHONE.muted }}>{ago(artifact.modified_time || artifact.created_time)}</span>
      </div>
      <button type="button" onClick={() => onOpen(artifact)}
              className="min-h-[44px] text-left text-[17px] font-semibold leading-snug break-words"
              style={{ color: PHONE.ink }}>
        {title}
      </button>
      {excerpt && <p className="m-0 line-clamp-3 text-[15px] leading-normal break-words" style={{ color: '#3D3950' }}>{excerpt}</p>}
    </article>
  );
}
