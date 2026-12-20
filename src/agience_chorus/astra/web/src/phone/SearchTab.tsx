/**
 * Search on the phone: one field at the top, and what Mantle's search finds across everything the
 * person can read, in the order it answers. A result opens full screen like any artifact.
 */
import { useState, type FormEvent } from 'react';

import { searchGlobal } from '../api/search';
import NoSearchResults from '../components/search/NoSearchResults';
import { EMPTY_STATE } from '../constants/strings';
import type { Artifact } from '../context/workspace/workspace.types';
import FeedItem from './FeedItem';
import { PHONE } from './TabBar';

export default function SearchTab({ onOpen }: { onOpen: (a: Artifact) => void }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<Artifact[] | null>(null);
  const [searched, setSearched] = useState('');
  const [asking, setAsking] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setAsking(true);
    setSearched(text);
    try {
      const r = await searchGlobal({ query_text: text });
      setFound((r.artifacts ?? []) as Artifact[]);
    } catch {
      setFound([]);
    } finally {
      setAsking(false);
    }
  };

  return (
    <>
      <form role="search" onSubmit={submit} className="px-4 pb-3 pt-5">
        <label className="flex min-h-[48px] w-full items-center gap-2.5 rounded-full border bg-white px-4" style={{ borderColor: PHONE.line }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={PHONE.muted} strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} enterKeyHint="search"
                 aria-label="Search everything you can read" placeholder="Search"
                 className="min-h-[44px] min-w-0 flex-1 bg-transparent text-base outline-none" style={{ color: PHONE.ink }} />
        </label>
      </form>
      <main className="flex flex-col gap-2.5 px-3 pb-4" aria-live="polite">
        {asking
          ? <p role="status" className="px-2 py-8 text-center text-[15px] break-words" style={{ color: PHONE.muted }}>{EMPTY_STATE.SEARCHING_FOR(searched)}</p>
          : found === null
            ? null
            : found.length === 0
              ? <NoSearchResults query={searched} className="py-8" />
              : found.map((a) => <FeedItem key={a.id} artifact={a} onOpen={onOpen} />)}
      </main>
    </>
  );
}
