/** The phone Facet's five tabs, in thumb reach at the foot of the screen. */
import type { ReactElement } from 'react';

/** The phone Facet's colours, from the Agience phone UX design. */
export const PHONE = {
  ink: '#1F1B2E',
  muted: '#5F5B6B',
  accent: '#6D28D9',
  line: '#E6E1EF',
  wash: '#F7F5FB',
} as const;

export type Tab = 'home' | 'search' | 'create' | 'inbox' | 'you';

const ICONS: Record<Exclude<Tab, 'create'>, ReactElement> = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></>,
  inbox: <path d="M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6H3v-6z" />,
  you: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>,
};

const LABELS: Record<Tab, string> = { home: 'Home', search: 'Search', create: 'Create', inbox: 'Inbox', you: 'You' };

function Item({ id, tab, onTab, badge }: { id: Exclude<Tab, 'create'>; tab: Tab; onTab: (t: Tab) => void; badge?: number }) {
  const on = id === tab;
  const colour = on ? PHONE.accent : PHONE.muted;
  return (
    <button type="button" onClick={() => onTab(id)} aria-current={on ? 'page' : undefined}
            className="relative flex min-h-[48px] min-w-[56px] flex-col items-center justify-center gap-0.5 text-[11px]"
            style={{ color: colour, fontWeight: on ? 600 : 400 }}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={colour} strokeWidth={on ? 2 : 1.8}
           strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[id]}</svg>
      {LABELS[id]}
      {badge ? <span className="absolute right-2.5 top-0.5 rounded-full px-1.5 text-[11px] font-bold text-white"
                     style={{ background: '#C2410C' }} aria-label={`${badge} waiting`}>{badge}</span> : null}
    </button>
  );
}

export function TabBar({ tab, onTab, inbox }: { tab: Tab; onTab: (t: Tab) => void; inbox?: number }) {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t bg-white px-2 pt-1.5"
         style={{ borderColor: PHONE.line, paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}>
      <Item id="home" tab={tab} onTab={onTab} />
      <Item id="search" tab={tab} onTab={onTab} />
      <button type="button" aria-label="Create" aria-current={tab === 'create' ? 'page' : undefined}
              onClick={() => onTab('create')}
              className="flex h-11 w-14 items-center justify-center rounded-[14px]" style={{ background: PHONE.accent }}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
      <Item id="inbox" tab={tab} onTab={onTab} badge={inbox} />
      <Item id="you" tab={tab} onTab={onTab} />
    </nav>
  );
}
