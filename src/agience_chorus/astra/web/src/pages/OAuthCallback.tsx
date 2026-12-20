import { useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { armConnected, finishConnect, type ConnectedSource } from '@/api/connect';
import { TimerNotArmed } from '@/api/armTimer';
import { confirmArmTimer, confirmHostedJob } from '@/components/common/confirmRun';
import { ConfirmContext } from '@/context/dialog/ConfirmContext';

/**
 * Where a provider sends the person back after they consent to connect a source (api/connect):
 * Iris writes the sources the person picked, each gets a timer that reads it, and the person turns
 * each on here with one approval at Origin.
 */
export default function OAuthCallback() {
  const navigate = useNavigate();
  const location = useLocation();
  const dialog = useContext(ConfirmContext);
  const [connected, setConnected] = useState<ConnectedSource[] | null>(null);
  // Per source: 'on', 'turning', or what stopped it turning on ('' when the person declined).
  const [on, setOn] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (params.get('error')) {
      setError('You did not give consent, so nothing was connected.');
      return;
    }
    if (!code || !state) {
      setError('The provider sent no consent back. Start the connect again.');
      return;
    }
    finishConnect(code, state).then(setConnected, (e: unknown) => {
      setError(e instanceof Error && e.message ? e.message : 'The source could not be connected.');
    });
  }, [location.search]);

  const turnOn = (c: ConnectedSource) => {
    if (!dialog) return;
    setOn((was) => ({ ...was, [c.source]: 'turning' }));
    armConnected(c, (titles) => confirmArmTimer(dialog, titles), () => confirmHostedJob(dialog)).then(
      () => setOn((was) => ({ ...was, [c.source]: 'on' })),
      (e: unknown) => setOn((was) => ({
        ...was,
        [c.source]: e instanceof TimerNotArmed ? '' : (e instanceof Error && e.message ? e.message : 'It was not turned on.'),
      })),
    );
  };
  const stopped = (c: ConnectedSource) => ['', 'on', 'turning', undefined].includes(on[c.source]) ? '' : on[c.source];

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-4 px-5 py-10">
      <h1 className="text-[22px] font-bold">Connect a source</h1>
      {error && <p role="alert" className="text-[15px]">{error}</p>}
      {!error && connected === null && <p className="text-[15px]">Connecting…</p>}
      {connected && (
        <>
          <p className="text-[15px]">
            Turn each source on to start reading it into your Inbox. You approve each at Origin.
          </p>
          <ul aria-label="Connected sources" className="flex flex-col gap-2">
            {connected.map((c) => (
              <li key={c.source} className="flex flex-col rounded-xl border px-3 py-2">
                <div className="flex min-h-[44px] items-center justify-between gap-3">
                  <span className="text-base font-semibold">{c.title}</span>
                  {on[c.source] === 'on'
                    ? <span className="text-[15px]">On</span>
                    : (
                      <button type="button" disabled={on[c.source] === 'turning'} onClick={() => turnOn(c)}
                              className="min-h-[44px] rounded-xl px-4 text-[15px] font-semibold underline">
                        {on[c.source] === 'turning' ? 'Turning on…' : 'Turn on'}
                      </button>
                    )}
                </div>
                {stopped(c) && <p role="alert" className="pb-1 text-[15px]">{stopped(c)}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" onClick={() => navigate('/', { replace: true })}
              className="min-h-[44px] self-start text-[15px] underline">
        Back to the app
      </button>
    </main>
  );
}
