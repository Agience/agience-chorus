/**
 * The phone Inbox's read of the feed (`api/feed`), split into its bands: Needs you (each row the node
 * marks `needs`, with its reason: a request, a notice, or any other row that waits on the person,
 * and each invite made for the person and still waiting, as the Inbox's `invites` operation lists
 * them, and each grant request Mantle lists for the person to answer) and For you (every other
 * changed row). The Inbox and its badge share one read of it.
 */
import { useEffect, useState } from 'react';

import { contextOf, readFeed, type FeedRow } from '../api/feed';
import { waitingGrantRequests, type GrantRequest } from '../api/grantRequests';
import { INVITE_CONTENT_TYPE, offeredInvites, type OfferedInvite } from '../api/invites';
import { NOTICE_CONTENT_TYPE, noticeOf, type Notice } from '../api/notices';
import { SLIP_CONTENT_TYPE, type Slip } from '../api/slips';

/** One request waiting on the person: the slip, its title, and where it lives. */
export interface Waiting { id: string; slip: Slip; title: string; collection?: string }

/** The feed read into its bands: in Needs you the requests, the notices and every other row that
 * waits on the person (`named`, each with its `needs` line), and the rest. */
export interface Bands { waiting: Waiting[]; notices: Notice[]; named: FeedRow[]; invites: OfferedInvite[]; asks: GrantRequest[]; forYou: FeedRow[]; caughtUp: boolean }

/** How many items need the person: the Inbox badge counts these and nothing else. */
export const needsYou = (b: Bands | null | 'failed'): number =>
  (b && b !== 'failed' ? b.waiting.length + b.notices.length + b.named.length + b.invites.length + b.asks.length : 0);

/** The request a slip row the node marks `needs` holds, or `null`. */
function requestOf(a: FeedRow): Waiting | null {
  if (!a.id || !a.needs || a.content_type !== SLIP_CONTENT_TYPE) return null;
  let slip: Slip;
  try { slip = JSON.parse(String(a.content || '{}')) as Slip; } catch { return null; }
  return { id: a.id, slip, title: String(contextOf(a).title || '') || 'A request', collection: a.collection_id };
}

/** `rows` split into Needs you (each row the node marks `needs`, and the waiting `invites`) and For
 * you (the rest but slips, notices and invite records, which say nothing by themselves), each in the
 * order the node ranked them, and whether nothing new is left after them. */
function bandsOf(rows: FeedRow[], invites: OfferedInvite[], asks: GrantRequest[], caughtUp: boolean): Bands {
  const out: Bands = { waiting: [], notices: [], named: [], invites, asks, forYou: [], caughtUp };
  for (const a of rows) {
    if (!a.id) continue;
    const quiet = a.content_type === SLIP_CONTENT_TYPE || a.content_type === NOTICE_CONTENT_TYPE
      || a.content_type === INVITE_CONTENT_TYPE;
    const request = requestOf(a);
    const notice = a.needs && a.content_type === NOTICE_CONTENT_TYPE ? noticeOf(a) : null;
    if (request) out.waiting.push(request);
    else if (notice) out.notices.push(notice);
    else if (a.needs) out.named.push(a);
    else if (!quiet) out.forYou.push(a);
  }
  return out;
}

/** The feed's bands for `personId`: `null` while read, `'failed'` when the read failed, and a call
 * that reads them again. */
export function useBands(personId: string | undefined): [Bands | null | 'failed', () => void] {
  const [bands, setBands] = useState<Bands | null | 'failed'>(null);
  const [reads, setReads] = useState(0);
  useEffect(() => {
    if (!personId) { setBands({ waiting: [], notices: [], named: [], invites: [], asks: [], forYou: [], caughtUp: true }); return; }
    let live = true;
    // An Inbox with no invites list yet (no Inbox, or Crystal not answering), or no grant requests
    // read, shows the feed alone.
    Promise.all([readFeed(), offeredInvites().catch(() => [] as OfferedInvite[]),
                 waitingGrantRequests().catch(() => [] as GrantRequest[])])
      .then(([page, invites, asks]) => { if (live) setBands(bandsOf(page.items, invites, asks, page.caughtUp)); },
            () => { if (live) setBands('failed'); });
    return () => { live = false; };
  }, [personId, reads]);
  return [bands, () => setReads((n) => n + 1)];
}
