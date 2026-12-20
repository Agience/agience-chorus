/**
 * The phone's Connect a source sheet: each provider some type lets a person connect (`ui.connect`),
 * with the kinds it gives. One tap sends the person to that provider's consent, once for all its
 * kinds, and they come back to the app to turn each source on (api/connect).
 */
import { useState } from 'react';
import { beginConnect, type ConnectableProvider } from '../api/connect';
import { PHONE } from './TabBar';

export default function ConnectSheet({ providers, inboxId, onClose }: {
  providers: ConnectableProvider[]; inboxId: string; onClose: () => void;
}) {
  const [said, setSaid] = useState('');
  const [going, setGoing] = useState('');
  const connect = (p: ConnectableProvider) => {
    setGoing(p.provider);
    setSaid('');
    beginConnect(p.provider, p.kinds, inboxId, p.label)
      .then((url) => { window.location.assign(url); })
      .catch((e: unknown) => {
        setGoing('');
        setSaid(e instanceof Error && e.message ? e.message : `${p.label} could not be connected just now.`);
      });
  };
  return (
    <div role="dialog" aria-label="Connect a source" className="fixed inset-0 z-[60] flex flex-col justify-end bg-black/30">
      <div className="rounded-t-2xl bg-white px-4 pb-6 pt-3" style={{ color: PHONE.ink }}>
        <div className="flex items-center justify-between pb-2">
          <span className="text-[17px] font-semibold">Connect a source</span>
          <button type="button" onClick={onClose} className="min-h-[44px] rounded-xl px-4 text-[15px] font-semibold"
                  style={{ color: PHONE.muted }}>Cancel</button>
        </div>
        <p className="pb-3 text-[15px]" style={{ color: PHONE.muted }}>
          What arrives there comes into your Inbox. You consent at the provider, then turn each one on here.
        </p>
        <ul aria-label="Providers" className="flex flex-col gap-2 pb-2">
          {providers.map((p) => (
            <li key={p.provider}>
              <button type="button" disabled={Boolean(going)} onClick={() => connect(p)}
                      className="flex min-h-[56px] w-full flex-col items-start justify-center rounded-xl border px-3 text-left"
                      style={{ borderColor: PHONE.line }}>
                <span className="text-base font-semibold">{going === p.provider ? `Opening ${p.label}…` : `Connect ${p.label}`}</span>
                <span className="text-[13px]" style={{ color: PHONE.muted }}>{p.kinds.map((k) => k.label).join(', ')}</span>
              </button>
            </li>
          ))}
        </ul>
        {said && <p role="alert" className="text-[15px]">{said}</p>}
      </div>
    </div>
  );
}
