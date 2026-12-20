/**
 * Share on the phone: a sheet over the artifact, one column, every target 44 px or more. Who has the artifact,
 * each share a grant the person can revoke, and Add a person: the people in your records whose name holds what
 * you type, or a new address, which Origin describes before anything is sent. It
 * draws `useShareState`, the same state the desktop dialog draws, so the two do the same thing.
 */
import { describeItem } from '@/api/authority';
import { shownRole } from '@/api/collections';
import { useShareState } from '../components/common/useShareState';
import { PHONE } from './TabBar';

const TARGET = 'min-h-[44px] rounded-xl px-4 text-[15px] font-semibold disabled:opacity-50';

export default function ShareSheet({ artifactId, onClose }: { artifactId: string; onClose: () => void }) {
  const {
    people, pickPerson, item, workspaceName, email, setEmail, roles, role, setRole, sending, inviteError, sentTo, pendingTo, preview,
    grants, busy, user, reader, handleRevoke, handleInvite, handleConfirm, cancelPending, mayNotShare, members, declined,
  } = useShareState(true, artifactId);
  const title = workspaceName || 'this artifact';
  return (
    <div role="dialog" aria-label={`Share ${title}`} className="fixed inset-0 z-[60] flex flex-col justify-end bg-black/30">
      <div className="max-h-[90vh] overflow-y-auto overflow-x-hidden rounded-t-2xl bg-white px-5 pt-3"
           style={{ color: PHONE.ink, paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
        <div className="flex items-center justify-between">
          <h2 className="min-w-0 truncate text-[20px] font-bold">Share {title}</h2>
          <button type="button" onClick={onClose} className={TARGET} style={{ color: PHONE.accent }}>Done</button>
        </div>

        <h3 className="mt-4 text-[13px] font-semibold uppercase" style={{ color: PHONE.muted }}>Who has it</h3>
        {grants === 'loading' ? <p style={{ color: PHONE.muted }}>Loading…</p>
          : grants === 'hidden' ? <p style={{ color: PHONE.muted }}>Only the people who manage it see who has it.</p>
          : grants === 'unread' ? <p style={{ color: PHONE.muted }}>Who has it could not be read. Close and open again.</p>
          : members.length === 0 ? <p style={{ color: PHONE.muted }}>No one else yet.</p>
          : (
            <ul className="divide-y" style={{ borderColor: PHONE.line }}>
              {members.map((g) => {
                const pending = g.mark !== 'member';
                const you = !pending && g.grantee_id === user?.id;
                const who = pending ? (g.target_entity || 'An invite sent by email')
                  : you ? 'You' : (g.name || `Someone (${String(g.grantee_id).slice(0, 8)})`);
                return (
                  <li key={g.id} data-testid="phone-share-member" className="flex min-h-[56px] items-center gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[16px]">{who}</div>
                      <div className="text-[13px]" style={{ color: PHONE.muted }}>
                        {declined(g) ? 'Invite declined' : pending ? 'Invite not yet accepted' : 'Has access'}
                      </div>
                    </div>
                    {!you && (
                      <button type="button" disabled={busy === g.id} className={TARGET}
                              style={{ border: `1px solid ${PHONE.line}`, color: '#B91C1C' }}
                              onClick={() => { void handleRevoke(g, pending ? `Invite to ${who} revoked` : `${who} no longer has access`); }}>
                        {pending ? 'Revoke' : 'Remove'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

        <h3 className="mt-5 text-[13px] font-semibold uppercase" style={{ color: PHONE.muted }}>Add a person</h3>
        {mayNotShare ? (
          <p style={{ color: PHONE.muted }}>You can open this but not share it. Ask someone who manages it.</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            <input type="text" inputMode="email" autoComplete="off" aria-label="Name or email" placeholder="Name or email"
                   value={email} onChange={(e) => setEmail(e.target.value)} disabled={!!pendingTo}
                   className="min-h-[44px] w-full rounded-xl border px-3 text-[16px]" style={{ borderColor: PHONE.line }} />
            {people.length > 0 && (
              <ul aria-label="People" className="divide-y rounded-xl border" style={{ borderColor: PHONE.line }}>
                {people.map((p) => (
                  <li key={p.id}>
                    <button type="button" data-testid="phone-share-person" onClick={() => pickPerson(p)}
                            disabled={!role} className="min-h-[44px] w-full px-3 text-left text-[16px]">
                      {p.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)} disabled={!roles.length || !!pendingTo}
                    className="min-h-[44px] w-full rounded-xl border bg-white px-3 text-[16px]" style={{ borderColor: PHONE.line }}>
              {roles.map((r) => <option key={r.name} value={r.name}>{shownRole(r.name)}</option>)}
            </select>
            {inviteError && <p role="alert" className="text-[14px] text-red-700">{inviteError}</p>}
            {!pendingTo ? (
              <button type="button" onClick={handleInvite} disabled={sending || !email.includes('@') || !role} className={TARGET}
                      style={{ background: PHONE.ink, color: '#fff' }}>
                Invite
              </button>
            ) : (
              <div data-testid="phone-share-confirm" className="rounded-xl border p-3 text-[15px]" style={{ borderColor: PHONE.line }}>
                <p>Invite {pendingTo} to {title}?</p>
                <p className="mt-1" style={{ color: PHONE.muted }}>
                  {preview ? <>Origin holds {describeItem(preview, typeof item === 'object' ? item.title : undefined, reader)}.</>
                    : 'Reading what Origin holds…'}
                </p>
                <div className="mt-2.5 flex gap-2.5">
                  <button type="button" onClick={() => { void handleConfirm(); }} disabled={sending || !preview} className={`${TARGET} flex-1`}
                          style={{ background: PHONE.ink, color: '#fff' }}>
                    {sending ? 'Sending…' : 'Send invite'}
                  </button>
                  <button type="button" onClick={cancelPending} disabled={sending} className={TARGET}
                          style={{ border: `1px solid ${PHONE.line}` }}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {sentTo && <p data-testid="phone-share-sent" style={{ color: PHONE.muted }}>Invite sent to {sentTo.email}. They sign in with that address to accept it.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
