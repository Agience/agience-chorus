/**
 * The phone Facet: Agience on a phone as its own installable web app (the manifest's start URL is
 * `/phone`). Phone first, not a smaller web page: one column, one thing at a time, five tabs in
 * thumb reach (Home, Search, Create, Inbox, You), no sideways scroll, tap targets of 44 px or more.
 *
 * It runs inside the same providers as the workspace page, so it reads the person's workspaces and
 * the active workspace's artifacts from them, and every artifact shows its type's label and colour
 * from the content type registry: nothing here is written for one type. It only invokes and
 * displays: the feed is the workspace in its own order, and a type chip asks Mantle's search for
 * that type within the workspace.
 */
import { useContext, useEffect, useState } from 'react';

import { searchWorkspace } from '../api/search';

import { useWorkspace } from '../hooks/useWorkspace';
import { useWorkspaces } from '../hooks/useWorkspaces';
import { getSearchableTypes, type ContentTypeDefinition } from '../registry/content-types';
import { useContainerView } from '../hooks/useContainerView';
import type { ViewChoices } from '../api/collections';
import type { Artifact } from '../context/workspace/workspace.types';
import { PHONE, TabBar, type Tab } from './TabBar';
import ArtifactView from './ArtifactView';
import FeedItem from './FeedItem';
import SearchTab from './SearchTab';
import InboxTab from './InboxTab';
import { needsYou, useBands } from './inboxFeed';
import { AuthContext } from '../context/auth/AuthContext';
import YouTab from './YouTab';
import CreateTab from './CreateTab';
import { newChat } from '../utils/newChat';


function WorkspaceSheet({ onClose }: { onClose: () => void }) {
  const { workspaces, activeWorkspaceId, setActiveWorkspaceId } = useWorkspaces();
  return (
    <div role="dialog" aria-label="Switch workspace" className="fixed inset-0 z-50 flex flex-col justify-end bg-black/30" onClick={onClose}>
      <div className="max-h-[70vh] overflow-y-auto rounded-t-3xl bg-white px-4 pb-8 pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="px-2 py-3 text-[13px] font-semibold" style={{ color: PHONE.muted }}>Workspaces</div>
        {workspaces.map((w) => (
          <button key={w.id} type="button"
                  onClick={() => { setActiveWorkspaceId(w.id); onClose(); }}
                  aria-current={w.id === activeWorkspaceId ? 'true' : undefined}
                  className="flex min-h-[48px] w-full items-center rounded-xl px-3 text-left text-base"
                  style={{ color: PHONE.ink, fontWeight: w.id === activeWorkspaceId ? 600 : 400,
                           background: w.id === activeWorkspaceId ? PHONE.wash : 'transparent' }}>
            {w.name || 'Untitled'}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The artifacts of one type in the workspace, as Mantle's search answers; `null` while it asks. */
function useOfType(workspaceId: string | null, type: ContentTypeDefinition | null): Artifact[] | null {
  const [found, setFound] = useState<Artifact[] | null>(null);
  useEffect(() => {
    if (!type || !workspaceId) { setFound(null); return; }
    let live = true;
    setFound(null);
    searchWorkspace({ query_text: '', collection_id: workspaceId, types: [type.content_type] })
      .then((r) => { if (live) setFound((r.artifacts ?? []) as Artifact[]); })
      .catch(() => { if (live) setFound([]); });
    return () => { live = false; };
  }, [workspaceId, type]);
  return found;
}

function TypeSheet({ onPick, onClose }: { onPick: (t: ContentTypeDefinition) => void; onClose: () => void }) {
  return (
    <div role="dialog" aria-label="Show a type" className="fixed inset-0 z-50 flex flex-col justify-end bg-black/30" onClick={onClose}>
      <div className="max-h-[70vh] overflow-y-auto rounded-t-3xl bg-white px-4 pb-8 pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="px-2 py-3 text-[13px] font-semibold" style={{ color: PHONE.muted }}>Show a type</div>
        {getSearchableTypes().map((t) => (
          <button key={t.id} type="button" onClick={() => { onPick(t); onClose(); }}
                  className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-base" style={{ color: PHONE.ink }}>
            <span className="h-3 w-3 flex-none rounded-full" style={{ background: t.color }} aria-hidden="true" />
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
            className="min-h-[44px] rounded-full border px-3.5 text-sm"
            style={on ? { background: PHONE.ink, color: '#fff', borderColor: PHONE.ink }
                      : { background: '#fff', color: PHONE.ink, borderColor: PHONE.line }}>
      {children}
    </button>
  );
}

/** The view's choices for All: nothing set apart chosen, every kind, the container's own order. */
const ALL: ViewChoices = { apart: [], kinds: [], hidden_kinds: [], sort: '' };
const NONE: Artifact[] = [];

function Home({ onAsk, onOpen }: { onAsk: () => void; onOpen: (a: Artifact) => void }) {
  const { activeWorkspace, activeWorkspaceId } = useWorkspaces();
  const { artifacts } = useWorkspace();
  const [switching, setSwitching] = useState(false);
  const [picking, setPicking] = useState(false);
  const [type, setType] = useState<ContentTypeDefinition | null>(null);
  const ofType = useOfType(activeWorkspaceId, type);
  // All is the workspace's view as Crystal runs it: the person's artifacts, with what the types set
  // apart (archived, a reminder's schedule and notices) left out, as the desktop shows it.
  const { view } = useContainerView(activeWorkspaceId ?? '', ALL, artifacts ?? NONE);
  const shown = type ? ofType : (view ? view.artifacts : null);
  const name = activeWorkspace?.name || 'Workspace';
  return (
    <>
      <header className="flex items-center px-4 pb-2 pt-5">
        <button type="button" onClick={() => setSwitching(true)} aria-label={`Switch workspace (now ${name})`}
                className="flex min-h-[44px] min-w-0 items-center gap-1.5" style={{ color: PHONE.ink }}>
          <span className="truncate text-[22px] font-bold">{name}</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
      </header>
      <div className="px-4 pb-2.5 pt-1">
        <button type="button" onClick={onAsk}
                className="flex min-h-[48px] w-full items-center gap-2.5 rounded-full border bg-white px-4 text-left text-[15px]"
                style={{ borderColor: PHONE.line, color: PHONE.muted }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={PHONE.accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>
          <span className="truncate">Ask anything in {name}</span>
        </button>
      </div>
      <div className="flex flex-wrap gap-2 px-4 pb-3" role="group" aria-label="Show by type">
        <Chip on={!type} onClick={() => setType(null)}>All</Chip>
        {type && <Chip on onClick={() => setPicking(true)}>{type.label}</Chip>}
        <Chip on={false} onClick={() => setPicking(true)}>Types</Chip>
      </div>
      <main className="flex flex-col gap-2.5 px-3 pb-4">
        {shown === null
          ? <p className="px-2 py-8 text-center text-[15px]" style={{ color: PHONE.muted }}>Looking…</p>
          : shown.length === 0
            ? <p className="px-2 py-8 text-center text-[15px]" style={{ color: PHONE.muted }}>Nothing here yet.</p>
            : shown.map((a) => <FeedItem key={a.id} artifact={a} onOpen={onOpen} />)}
      </main>
      {switching && <WorkspaceSheet onClose={() => setSwitching(false)} />}
      {picking && <TypeSheet onPick={setType} onClose={() => setPicking(false)} />}
    </>
  );
}

/** The Ask bar's composer: a question for the open workspace, made a chat that opens at once, where its answer
 * comes. A create that fails keeps the question to send again. */
function AskSheet({ workspaceId, name, onAsked, onClose }:
  { workspaceId: string | null; name: string; onAsked: (a: Artifact) => void; onClose: () => void }) {
  const { createArtifact } = useWorkspace();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const send = async () => {
    if (!text.trim() || !workspaceId || sending) return;
    setSending(true);
    try {
      const made = await createArtifact(newChat(text, workspaceId));
      if (made) onAsked(made);
    } finally {
      setSending(false);
    }
  };
  return (
    <div role="dialog" aria-label={`Ask in ${name}`} className="fixed inset-0 z-50 flex flex-col justify-end bg-black/30" onClick={onClose}>
      <form className="flex flex-col gap-3 rounded-t-3xl bg-white px-4 pb-8 pt-4" onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea aria-label={`Ask anything in ${name}`} autoFocus rows={3} value={text}
                  onChange={(e) => setText(e.target.value)}
                  className="w-full rounded-2xl border px-4 py-3 text-base" style={{ borderColor: PHONE.line, color: PHONE.ink }} />
        <button type="submit" disabled={!text.trim() || !workspaceId || sending}
                className="min-h-[48px] rounded-full text-base font-semibold text-white disabled:opacity-50"
                style={{ background: PHONE.accent }}>
          {sending ? 'Asking…' : 'Ask'}
        </button>
      </form>
    </div>
  );
}

export default function PhoneFacet() {
  const [tab, setTab] = useState<Tab>('home');
  const [open, setOpen] = useState<Artifact | null>(null);
  const { activeWorkspace, activeWorkspaceId } = useWorkspaces();
  const [asking, setAsking] = useState(false);
  // One read of the feed serves the Inbox and its badge, which counts Needs you only.
  const feed = useBands(useContext(AuthContext)?.user?.id);
  return (
    <div className="flex min-h-[100dvh] w-full flex-col overflow-x-hidden"
         style={{ background: PHONE.wash, color: PHONE.ink }} data-facet="phone">
      <div className="flex-1 pb-[88px]">
        {tab === 'home' && <Home onAsk={() => setAsking(true)} onOpen={setOpen} />}
        {tab === 'search' && <SearchTab onOpen={setOpen} />}
        {tab === 'create' && <CreateTab onOpen={setOpen} />}
        {tab === 'inbox' && <InboxTab onOpen={setOpen} feed={feed} />}
        {tab === 'you' && <YouTab onOpen={setOpen} onWorkspace={() => setTab('home')} />}
      </div>
      <TabBar tab={tab} onTab={setTab} inbox={needsYou(feed[0])} />
      {asking && <AskSheet workspaceId={activeWorkspaceId} name={activeWorkspace?.name || 'Workspace'}
                           onAsked={(a) => { setAsking(false); setOpen(a); }} onClose={() => setAsking(false)} />}
      {open && <ArtifactView key={open.id} artifact={open} place={activeWorkspace?.name || 'Workspace'}
                             onBack={() => setOpen(null)} onOpen={setOpen} />}
    </div>
  );
}
