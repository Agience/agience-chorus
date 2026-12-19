/**
 * The phone's reminder sheet: once at a date and time, or monthly on a day at a time, on this
 * device's clock. It makes the reminder in the person's Inbox (api/reminders).
 */
import { useEffect, useState } from 'react';
import { cancelReminder, remindersAbout, setReminder, type Reminder, type When } from '../api/reminders';
import { PHONE } from './TabBar';

const FIELD = 'min-h-[44px] w-full rounded-xl border px-3 text-base';

export default function RemindSheet({ about, title, person, inboxId, onClose, onSet }: {
  about: string; title: string; person: string; inboxId: string;
  onClose: () => void; onSet: (said: string) => void;
}) {
  const [how, setHow] = useState<'once' | 'monthly'>('once');
  const [at, setAt] = useState('');
  const [day, setDay] = useState(1);
  const [time, setTime] = useState('09:00');
  const [said, setSaid] = useState('');
  // The reminders set about the artifact; `'failed'` when they could not be read.
  const [set, setSet] = useState<Reminder[] | 'failed'>([]);
  const [reads, setReads] = useState(0);
  useEffect(() => {
    let live = true;
    remindersAbout(about, person).then((r) => { if (live) setSet(r); }, () => { if (live) setSet('failed'); });
    return () => { live = false; };
  }, [about, person, reads]);
  const cancel = (r: Reminder) => cancelReminder(r.id)
    .then(() => setReads((n) => n + 1))
    .catch((e: unknown) => setSaid(e instanceof Error && e.message ? e.message : 'The reminder was not cancelled.'));
  const ready = how === 'once' ? Boolean(at) : Boolean(time) && day >= 1 && day <= 28;
  const save = () => {
    const when: When = how === 'once' ? { once: at } : { monthly: { day, time } };
    setReminder(inboxId, about, title, person, when)
      .then(() => onSet(how === 'once' ? `Reminder set for ${at.replace('T', ' ')}.` : `Reminder set for the ${day} of each month at ${time}.`))
      .catch((e: unknown) => setSaid(e instanceof Error && e.message ? e.message : 'The reminder was not set.'));
  };
  return (
    <div role="dialog" aria-label={`Remind me about ${title}`} className="fixed inset-0 z-[60] flex flex-col justify-end bg-black/30">
      <div className="rounded-t-2xl bg-white px-4 pb-6 pt-3" style={{ color: PHONE.ink }}>
        <div className="flex items-center justify-between pb-2">
          <span className="text-[17px] font-semibold">Remind me</span>
          <button type="button" onClick={onClose} className="min-h-[44px] rounded-xl px-4 text-[15px] font-semibold"
                  style={{ color: PHONE.muted }}>Cancel</button>
        </div>
        {set === 'failed' && (
          <div role="alert" className="flex min-h-[44px] items-center justify-between pb-3 text-[15px]">
            <span>Your reminders could not be read just now.</span>
            <button type="button" onClick={() => setReads((n) => n + 1)} className="min-h-[44px] px-3 font-semibold"
                    style={{ color: PHONE.accent }}>Retry</button>
          </div>
        )}
        {set !== 'failed' && set.length > 0 && (
          <ul aria-label="Reminders set" className="pb-3">
            {set.map((r) => (
              <li key={r.id} className="flex min-h-[44px] items-center justify-between text-[15px]">
                <span>{r.when}</span>
                <button type="button" onClick={() => void cancel(r)} aria-label={`Cancel the reminder: ${r.when}`}
                        className="min-h-[44px] px-3 text-[15px] font-semibold" style={{ color: PHONE.muted }}>Cancel</button>
              </li>
            ))}
          </ul>
        )}
        <div role="radiogroup" aria-label="How often" className="flex gap-2 pb-3">
          {(['once', 'monthly'] as const).map((h) => (
            <button key={h} type="button" role="radio" aria-checked={how === h} onClick={() => setHow(h)}
                    className="min-h-[44px] flex-1 rounded-xl border text-[15px] font-semibold"
                    style={{ borderColor: how === h ? PHONE.ink : PHONE.line, background: how === h ? PHONE.ink : '#fff',
                             color: how === h ? '#fff' : PHONE.ink }}>
              {h === 'once' ? 'Once' : 'Monthly'}
            </button>
          ))}
        </div>
        {how === 'once' ? (
          <label className="block pb-3 text-[13px]" style={{ color: PHONE.muted }}>When
            <input type="datetime-local" aria-label="When" value={at} onChange={(e) => setAt(e.target.value)}
                   className={FIELD} style={{ borderColor: PHONE.line, color: PHONE.ink }} />
          </label>
        ) : (
          <div className="flex gap-2 pb-3">
            <label className="block flex-1 text-[13px]" style={{ color: PHONE.muted }}>Day of the month
              <input type="number" aria-label="Day of the month" min={1} max={28} value={day}
                     onChange={(e) => setDay(Number(e.target.value))}
                     className={FIELD} style={{ borderColor: PHONE.line, color: PHONE.ink }} />
            </label>
            <label className="block flex-1 text-[13px]" style={{ color: PHONE.muted }}>Time
              <input type="time" aria-label="Time" value={time} onChange={(e) => setTime(e.target.value)}
                     className={FIELD} style={{ borderColor: PHONE.line, color: PHONE.ink }} />
            </label>
          </div>
        )}
        {said && <p role="status" className="pb-2 text-[13px]" style={{ color: PHONE.muted }}>{said}</p>}
        <button type="button" onClick={save} disabled={!ready}
                className="flex min-h-[50px] w-full items-center justify-center rounded-[14px] text-base font-semibold disabled:opacity-50"
                style={{ background: PHONE.ink, color: '#fff' }}>
          Set reminder
        </button>
      </div>
    </div>
  );
}
