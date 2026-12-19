/**
 * The phone Inbox's read of the feed (`api/feed`), split into its bands: Needs you (each unsigned
 * permission slip naming the person as grantor, and each notice not done) and For you (every other
 * changed row). The Inbox and its badge share one read of it.
 */
import { useEffect, useState } from 'react';

import { contextOf, readFeed, type FeedRow } from '../api/feed';
import { NOTICE_CONTENT_TYPE, noticeOf, type Notice } from '../api/notices';
import { SLIP_CONTENT_TYPE, type Slip } from '../api/slips';

/** One request waiting on the person: the slip, its title, and where it lives. */
export interface Waiting { id: string; slip: Slip; title: string; collection?: string }

/** The feed read into its bands: the requests and the notices that need the person, and the rest. */
export interface Bands { waiting: Waiting[]; notices: Notice[]; forYou: FeedRow[] }

/** How many items need the person: the Inbox badge counts these and nothing else. */
export const needsYou = (b: Bands | null | 'failed'): number => (b && b !== 'failed' ? b.waiting.length + b.notices.length : 0);

/** The unsigned slip naming `personId` as grantor that `a` holds, or `null`. */
function requestOf(personId: string, a: FeedRow): Waiting | null {
  if (!a.id || a.content_type !== SLIP_CONTENT_TYPE) return null;
  let slip: Slip;
  try { slip = JSON.parse(String(a.content || '{}')) as Slip; } catch { return null; }
  if (slip.grantor !== personId || slip.sig || !Array.isArray(slip.actions) || !slip.actions.length) return null;
  return { id: a.id, slip, title: String(contextOf(a).title || '') || 'A request', collection: a.collection_id };
}

/** `rows` split into Needs you (requests, notices not done) and For you (the rest but other slips
 * and notices, which say nothing to the person by themselves). */
function bandsOf(personId: string, rows: FeedRow[]): Bands {
  const out: Bands = { waiting: [], notices: [], forYou: [] };
  for (const a of rows) {
    const request = requestOf(personId, a);
    const notice = a.content_type === NOTICE_CONTENT_TYPE ? noticeOf(a) : null;
    if (request) out.waiting.push(request);
    else if (notice) { if (notice.status !== 'done') out.notices.push(notice); }
    else if (a.id && a.content_type !== SLIP_CONTENT_TYPE && a.content_type !== NOTICE_CONTENT_TYPE) out.forYou.push(a);
  }
  return out;
}

/** The feed's bands for `personId`: `null` while read, `'failed'` when the read failed, and a call
 * that reads them again. */
export function useBands(personId: string | undefined): [Bands | null | 'failed', () => void] {
  const [bands, setBands] = useState<Bands | null | 'failed'>(null);
  const [reads, setReads] = useState(0);
  useEffect(() => {
    if (!personId) { setBands({ waiting: [], notices: [], forYou: [] }); return; }
    let live = true;
    readFeed().then((page) => { if (live) setBands(bandsOf(personId, page.items)); },
                    () => { if (live) setBands('failed'); });
    return () => { live = false; };
  }, [personId, reads]);
  return [bands, () => setReads((n) => n + 1)];
}
