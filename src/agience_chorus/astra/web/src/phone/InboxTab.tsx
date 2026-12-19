/**
 * The Inbox on the phone: one read of the feed (`api/feed`), everything the person may read across
 * workspaces, in two bands. Needs you: each request, a permission slip (`api/slips`) that names them as
 * its grantor and is not yet signed (its version read when they answer it), and each notice not yet
 * done. For you: everything else that changed, newest first, each saying why it is there, the changes
 * under one collection as one item with a count, and each single item with its own actions in place
 * (`ArtifactActions`), as on its own screen.
 * Swipe right, or Approve, to approve it; swipe left, or Decline, to decline it. Either opens the
 * one signing screen, Origin's slip page, where the person's passkey (Face ID, a fingerprint)
 * signs the answer, and the signed slip is saved on the request. Undo after an approval signs its
 * revoke, kept beside the request. A notice (`api/notices`) opens its artifact by a tap. A read that
 * fails says so and offers Retry, so an empty Inbox always means nothing is there.
 */
import { useRef, useState, type PointerEvent } from 'react';

import { createArtifact, getArtifact, readArtifactVersion } from '../api/artifacts';
import { contextOf, type FeedRow } from '../api/feed';
import { doneNotice, noticeTarget, snoozeNotice, type Notice } from '../api/notices';
import type { Artifact } from '../context/workspace/workspace.types';
import { SLIP_CONTENT_TYPE, answerStoredSlip, signSlipAtOrigin, slipRevoking, slipTerms, type Slip } from '../api/slips';
import { useAuth } from '../hooks/useAuth';
import { PHONE } from './TabBar';
import ArtifactActions from './ArtifactActions';
import { useBands, type Bands, type Waiting } from './inboxFeed';

/** An approval the person may still undo: its revoke, made ready so Undo opens Origin at once. */
interface Undoable { title: string; revoke: Slip; collection?: string }

const SWIPE_PX = 72;

/** One For you item: the rows that changed under one collection (`key`, the collection that brings
 * them in), or one row shared on its own. */
interface Subject { key: string; rows: FeedRow[]; home?: FeedRow }

/** `rows` grouped by the collection that brings each in, newest first, so ten changes in a party are
 * one item with a count. A row shared on its own, or a collection itself, keys by its own id. */
function subjectsOf(rows: FeedRow[]): Subject[] {
  const by = new Map<string, Subject>();
  for (const r of rows) {
    const key = String(r.why || r.id);
    const s = by.get(key) ?? { key, rows: [] };
    if (r.id === key) s.home = r;
    else s.rows.push(r);
    by.set(key, s);
  }
  return [...by.values()];
}

const titleOf = (a: FeedRow) => String(contextOf(a).title || a.name || 'Untitled');

/** A subject's title and its why line. */
function shown(s: Subject): { title: string; why: string } {
  const name = s.home ? titleOf(s.home) : '';
  if (s.rows.length > 1) return { title: name || 'A shared collection', why: `${s.rows.length} changes` };
  if (s.rows.length === 1) return { title: titleOf(s.rows[0]), why: name ? `New in ${name}` : 'New where you are invited' };
  return { title: name, why: 'Shared with you' };
}

function Request({ item, onAnswer }: { item: Waiting; onAnswer: (item: Waiting, answer: 'approve' | 'decline') => void }) {
  const start = useRef<number | null>(null);
  const [dx, setDx] = useState(0);
  const down = (e: PointerEvent) => { start.current = e.clientX; };
  const move = (e: PointerEvent) => { if (start.current !== null) setDx(e.clientX - start.current); };
  const up = (e: PointerEvent) => {
    const moved = start.current === null ? 0 : e.clientX - start.current;
    start.current = null;
    setDx(0);
    if (moved >= SWIPE_PX) onAnswer(item, 'approve');
    else if (moved <= -SWIPE_PX) onAnswer(item, 'decline');
  };
  return (
    <article aria-label={item.title} onPointerDown={down} onPointerMove={move} onPointerUp={up}
             onPointerCancel={() => { start.current = null; setDx(0); }}
             className="flex touch-pan-y flex-col gap-2 rounded-2xl border px-4 py-3.5"
             style={{ background: '#fff', borderColor: PHONE.line, transform: `translateX(${dx}px)` }}>
      <div className="text-base font-semibold" style={{ color: PHONE.ink }}>{item.title}</div>
      <p className="text-[14px] leading-normal" style={{ color: PHONE.muted }}>{slipTerms(JSON.stringify(item.slip))}</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => onAnswer(item, 'decline')}
                className="min-h-[44px] flex-1 rounded-xl border text-[15px] font-semibold"
                style={{ borderColor: PHONE.line, color: PHONE.ink }}>Decline</button>
        <button type="button" onClick={() => onAnswer(item, 'approve')}
                className="min-h-[44px] flex-1 rounded-xl text-[15px] font-semibold text-white"
                style={{ background: PHONE.accent }}>Approve</button>
      </div>
    </article>
  );
}

/** The Inbox. `feed` is the read the phone already holds (its badge counts from it), so the tab reads
 * the feed once; alone, the tab reads it itself. */
export default function InboxTab({ onOpen, feed }: { onOpen: (a: Artifact) => void; feed?: [Bands | null | 'failed', () => void] }) {
  const { user } = useAuth();
  const own = useBands(feed ? undefined : user?.id);
  const [bands, readAgain] = feed ?? own;
  const act = (n: Notice, how: 'done' | 'snooze') => {
    (how === 'done' ? doneNotice(n) : snoozeNotice(n))
      .then(() => { setSaid(how === 'done' ? `Done: ${n.title}.` : `Snoozed until tomorrow morning: ${n.title}.`); readAgain(); })
      // A refusal reads as what did not happen, never as a status code.
      .catch(() => setSaid(how === 'done' ? `Not marked done: ${n.title}. Try again.` : `Not snoozed: ${n.title}. Try again.`));
  };
  /** One change opens itself; several open the collection they changed in. */
  const openSubject = (s: Subject) => {
    if (s.rows.length === 1) { onOpen(s.rows[0]); return; }
    if (s.home) { onOpen(s.home); return; }
    getArtifact(s.key).then((a) => onOpen(a as Artifact), () => setSaid('That collection cannot be opened now.'));
  };
  const openNotice = (n: Notice) => {
    noticeTarget(n).then(onOpen, () => setSaid(`${n.title} cannot be opened now.`));
  };
  const [said, setSaid] = useState('');
  const [undo, setUndo] = useState<Undoable | null>(null);

  const answer = (item: Waiting, choice: 'approve' | 'decline') => {
    setUndo(null);
    setSaid('');
    readArtifactVersion(item.id)
      .then(({ etag }) => answerStoredSlip(item.id, item.slip, etag, choice))
      .then(async (signed) => {
        readAgain();
        const approved = Array.isArray(signed.actions) && signed.actions.length > 0;
        setSaid(`${approved ? 'Approved' : 'Declined'}: ${item.title}.`);
        if (approved) setUndo({ title: item.title, revoke: await slipRevoking(signed), collection: item.collection });
      })
      .catch(() => setSaid(`Nothing was signed: ${item.title}. Try again.`));
  };

  const undoIt = (u: Undoable) => {
    setUndo(null);
    signSlipAtOrigin(u.revoke, 'approve')
      .then(async (revoke) => {
        if (u.collection) {
          await createArtifact(u.collection, JSON.stringify({ content_type: SLIP_CONTENT_TYPE, title: `Revoke: ${u.title}` }),
                               JSON.stringify(revoke));
        }
        setSaid(`Undone: ${u.title}.`);
      })
      .catch(() => setSaid(`Nothing was undone: ${u.title}. Try again.`));
  };

  return (
    <>
      <header className="px-4 pb-1 pt-5 text-[22px] font-bold" style={{ color: PHONE.ink }}>Inbox</header>
      <p className="px-4 pb-3 text-[15px] leading-normal" style={{ color: PHONE.muted }}>
        What waits on you to decide. Swipe right to approve, left to decline; your passkey signs it.
      </p>
      <div role="status" aria-live="polite" className="flex min-h-[44px] items-center gap-3 px-4 text-[15px]" style={{ color: PHONE.ink }}>
        <span className="flex-1">{said}</span>
        {undo && (
          <button type="button" onClick={() => undoIt(undo)} className="min-h-[44px] px-3 font-semibold" style={{ color: PHONE.accent }}>
            Undo
          </button>
        )}
      </div>
      {bands === null
        ? <p className="px-2 py-8 text-center text-[15px]" style={{ color: PHONE.muted }}>Looking…</p>
        : bands === 'failed'
          ? (
            <div role="alert" className="flex flex-col items-center gap-3 px-2 py-8 text-center text-[15px]" style={{ color: PHONE.ink }}>
              <p>Your Inbox could not be read just now.</p>
              <button type="button" onClick={readAgain} className="min-h-[44px] rounded-xl px-5 font-semibold text-white"
                      style={{ background: PHONE.accent }}>Retry</button>
            </div>
          )
          : (
            <>
              <section aria-label="Needs you" className="flex flex-col gap-2.5 px-3 pb-4">
                <h2 className="px-1 text-[13px] font-semibold uppercase" style={{ color: PHONE.muted }}>Needs you</h2>
                {bands.waiting.length === 0 && bands.notices.length === 0
                  ? <p className="px-2 py-6 text-center text-[15px]" style={{ color: PHONE.muted }}>Nothing waits on you.</p>
                  : bands.waiting.map((w) => <Request key={w.id} item={w} onAnswer={answer} />)}
                {bands.notices.length > 0 && (
                  <ul aria-label="Notices" className="divide-y rounded-2xl border bg-white" style={{ borderColor: PHONE.line }}>
                    {bands.notices.map((n) => (
                      <li key={n.id} className="flex items-center">
                        <button type="button" onClick={() => openNotice(n)}
                                className="flex min-h-[52px] min-w-0 flex-1 flex-col items-start justify-center px-4 py-2 text-left">
                          <span className="text-base" style={{ color: PHONE.ink }}>{n.title}</span>
                          {n.state && <span className="text-[13px]" style={{ color: PHONE.muted }}>Now {n.state}{n.status !== 'open' ? ` · ${n.status}` : ''}</span>}
                        </button>
                        <button type="button" onClick={() => act(n, 'snooze')} className="min-h-[44px] px-3 text-[15px]"
                                style={{ color: PHONE.muted }} aria-label={`Snooze ${n.title}`}>Snooze</button>
                        <button type="button" onClick={() => act(n, 'done')} className="min-h-[44px] px-3 text-[15px] font-semibold"
                                style={{ color: PHONE.accent }} aria-label={`Done: ${n.title}`}>Done</button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              {bands.forYou.length > 0 && (
                <section aria-label="For you" className="px-3 pb-6">
                  <h2 className="px-1 pb-2 text-[13px] font-semibold uppercase" style={{ color: PHONE.muted }}>For you</h2>
                  <ul className="divide-y rounded-2xl border bg-white" style={{ borderColor: PHONE.line }}>
                    {subjectsOf(bands.forYou).map((s) => {
                      const { title, why } = shown(s);
                      return (
                        <li key={s.key} className="flex items-center">
                          <button type="button" onClick={() => openSubject(s)}
                                  className="flex min-h-[52px] min-w-0 flex-1 flex-col items-start justify-center px-4 py-2 text-left">
                            <span className="text-base" style={{ color: PHONE.ink }}>{title}</span>
                            <span className="text-[13px]" style={{ color: PHONE.muted }}>{why}</span>
                          </button>
                          {s.rows.length <= 1 && (
                            <ArtifactActions compact artifact={s.rows[0] ?? s.home!} onSaid={setSaid} onGone={readAgain} />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </>
          )}
    </>
  );
}
