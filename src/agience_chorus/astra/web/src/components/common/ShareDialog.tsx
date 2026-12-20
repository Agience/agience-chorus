import { useId } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { actionsOf, describeGrantee, describeItem, describeParent } from '@/api/authority';
import { roleChange, roleHint, roleNamed, shownRole, type Role } from '@/api/collections';
import type { GrantResponse } from '@/api/types/grant';
import { expiryDay, expiryOf, hasExpired, sentOn } from './shareText';
import { useShareState } from './useShareState';

interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The artifact shared: any artifact, opened from first-party UI only (FR-030). */
  resourceId?: string;
  /** The workspace header's name for the same id. Kept for that caller; the dialog shows only the
   *  title it loads itself. */
  workspaceId?: string;
  workspaceName?: string;
}

// The role whose actions a grant holds exactly, else "Custom".
function roleOf(grant: GrantResponse, roles: Role[]): string {
  return roleNamed(actionsOf(grant as unknown as Record<string, unknown>), roles) ?? 'Custom';
}

export function ShareDialog({ open, onOpenChange, resourceId, workspaceId: legacyId }: ShareDialogProps) {
  // FR-030: any artifact is shared by its own id. What the person confirms is bound to Origin's
  // preview digest of exactly this id (review 14's intent, "what you confirm is what you share"),
  // which replaces the old check that the page's route named it.
  const workspaceId = resourceId || legacyId || '';
  // The visible labels name their boxes for a screen reader.
  const emailId = useId(), linkId = useId();
  const { people, pickPerson, item, parentNames, workspaceName, email, setEmail, roles, role, setRole, sending, inviteError, sentTo, pendingTo, resendOf, routeMismatch, preview, routeId, grants, fresh, busy, choosingRole, setChoosingRole, user, reader, deepLink, handleCopyLink, handleRevoke, handleChange, handleResend, cancelPending, handleInvite, handleConfirm, mayNotShare, members, declined } = useShareState(open, workspaceId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share {workspaceName || (item === 'missing' ? 'this artifact' : '…')}</DialogTitle>
          <DialogDescription>Pick someone from your people, invite an address, or copy a link.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-3">
            <label htmlFor={emailId} className="text-sm font-medium text-gray-700">Share with</label>
            <div className="flex gap-2">
              <input
                id={emailId}
                type="text"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Name or email"
                disabled={mayNotShare}
                className="flex-1 min-w-0 px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-gray-900"
                onKeyDown={(e) => e.key === 'Enter' && handleInvite()}
              />
              <select
                aria-label="Role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                disabled={mayNotShare || !roles.length}
                className="w-32 shrink-0 px-2 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-gray-900"
              >
                {roles.map((r) => (
                  <option key={r.name} value={r.name} title={roleHint(r.actions)}>{shownRole(r.name)}</option>
                ))}
              </select>
            </div>
            {people.length > 0 && (
              <ul aria-label="People" className="divide-y rounded-md border border-gray-200">
                {people.map((p) => (
                  <li key={p.id}>
                    <button type="button" data-testid="share-person" onClick={() => pickPerson(p)}
                            disabled={mayNotShare || !role}
                            className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 disabled:opacity-50">
                      {p.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {/* Every role offered, each with its one-line meaning; the chosen one stands out. */}
            {roles.length > 0 && (
              <ul className="space-y-0.5 text-xs" data-testid="share-role-hints">
                {roles.map((r) => (
                  <li key={r.name} aria-current={r.name === role ? 'true' : undefined}
                      data-testid={r.name === role ? 'share-role-hint' : undefined}
                      className={r.name === role ? 'text-gray-900' : 'text-gray-500'}>
                    {shownRole(r.name)}: {roleHint(r.actions)}
                  </li>
                ))}
              </ul>
            )}
            {inviteError && (
              <p role="alert" data-testid="share-invite-error"
                 className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {inviteError}
              </p>
            )}
            <button
              onClick={handleInvite}
              disabled={mayNotShare || sending || !email.includes('@') || !role}
              className="w-full bg-gray-900 text-white py-2 px-4 rounded-md hover:bg-gray-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm"
            >
              {sending ? 'Sending...' : 'Send invite'}
            </button>
            {mayNotShare && (
              <p className="text-xs text-gray-600" data-testid="invite-not-permitted">
                You can open this workspace but not share it. Ask someone who manages it to invite people.
              </p>
            )}
            {routeMismatch && (
              <p className="text-xs text-red-600" data-testid="invite-route-mismatch">
                Couldn&rsquo;t load this artifact, so it can&rsquo;t be shared.
              </p>
            )}
            {pendingTo && (
              <div className="text-xs text-gray-700 border border-gray-200 rounded p-2 space-y-2"
                data-testid="invite-confirm">
                <p>
                  {resendOf ? 'Send the invite again to ' : 'Invite '}{pendingTo} to
                  {' '}&ldquo;{workspaceName || 'this workspace'}&rdquo; ({resendOf?.resource_id || routeId})?
                </p>
                {preview ? (
                  <div data-testid="invite-preview" className="space-y-1">
                    <p>Origin holds {describeItem(preview, typeof item === 'object' ? item.title : undefined, reader)}.</p>
                    {typeof item === 'object' && item.isContainer && (
                      <p data-testid="invite-scope">The access reaches everything inside it, which inherits it.</p>
                    )}
                    <p>Origin holds it {preview.parents.length
                      ? <>inside {preview.parents.map((id) => describeParent(preview, id, parentNames[id], reader)).join(' \u2190 ')}</>
                      : <>as a top-level item</>}.</p>
                    <p>Already shared with: {preview.grantees.length
                      ? preview.grantees.map((g, i) => (
                          // The role by name; its actions on hover.
                          <span key={`${g.grantee_id}-${g.resource_id}`} title={g.actions.join(', ')} data-testid="preview-grantee">
                            {i ? '; ' : ''}{describeGrantee(g, reader)} ({g.effect === 'deny' ? 'denied: ' : ''}
                            {roleNamed(g.actions, roles) ?? 'Custom'}{g.resource_id === preview.resource_id ? ''
                              : ` on ${describeParent(preview, g.resource_id, parentNames[g.resource_id], reader)}`})
                          </span>))
                      : 'no one'}.</p>
                  </div>
                ) : <p className="text-gray-400">Reading what Origin holds\u2026</p>}
                <div className="flex gap-2">
                  <button onClick={() => { void handleConfirm(); }} disabled={sending || !preview || typeof item !== 'object'}
                    className="px-2 py-1 bg-gray-900 text-white rounded disabled:opacity-50">
                    {resendOf ? 'Confirm and resend' : 'Confirm and send'}
                  </button>
                  <button onClick={cancelPending} disabled={sending}
                    className="px-2 py-1 border border-gray-300 rounded">Cancel</button>
                </div>
              </div>
            )}
            {sentTo && (
              <p className="text-xs text-gray-600" data-testid="invite-sent">
                {sentTo.resource_id
                  ? <>Origin sent an invite to &ldquo;{sentTo.resource_name || 'a shared item'}&rdquo; ({sentTo.resource_id}) to {sentTo.email}.</>
                  : <>Invite sent to {sentTo.email}.</>}
                {' '}They sign in with that address to accept it.
              </p>
            )}
          </div>

          {grants !== 'hidden' && (
            <div className="space-y-2" data-testid="share-members">
              <label className="text-sm font-medium text-gray-700">People with access</label>
              {Object.keys(parentNames).length > 0 && (
                <p className="text-xs text-gray-500" data-testid="share-inherits">
                  Inherits from {Object.values(parentNames).join(', ')}
                </p>
              )}
              {Array.isArray(grants) && !fresh && (
                <p className="text-xs text-gray-400" data-testid="share-members-refreshing">Loading changes…</p>
              )}
              {grants === 'loading' ? (
                <p className="text-xs text-gray-400">Loading…</p>
              ) : grants === 'unread' ? (
                <p className="text-xs text-gray-500">Who has access could not be read. Close and open again to retry.</p>
              ) : members.length === 0 ? (
                <p className="text-xs text-gray-500">No one has been invited yet.</p>
              ) : (
                <ul className="divide-y divide-gray-100 border border-gray-100 rounded max-h-48 overflow-y-auto">
                  {members.map((g) => {
                    const pending = g.mark !== 'member';
                    const you = !pending && g.grantee_id === user?.id;
                    const who = pending
                      ? (g.target_entity || 'An invite sent by email')
                      : you ? 'You' : (g.name || `Someone (${String(g.grantee_id).slice(0, 8)})`);
                    // A member other than the caller can be given another role or an expiry; an invite
                    // is not changed (revoke it and send another), and the caller does not edit their own.
                    const editable = !pending && !you;
                    const roleLabel = roleOf(g, roles);
                    const day = expiryDay(g);
                    const expired = hasExpired(g);
                    return (
                      <li key={g.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs"
                          data-testid="share-member">
                        <div className="flex-1 min-w-[8rem]">
                          <div className="truncate text-gray-800">{who}</div>
                          <div className="text-gray-500">{roleLabel}{declined(g) ? ' · invite declined'
                            : pending ? ' · invite not yet accepted' : ''}{pending && sentOn(g)
                              ? ` · sent ${sentOn(g)}` : ''}{!editable && day ? ` · until ${day}` : ''}{expired
                              ? <span className="text-red-600" data-testid="share-expired"> · expired</span> : null}</div>
                        </div>
                        {editable && choosingRole === g.id ? (
                          <select aria-label={`Role for ${who}`} value={roleLabel} disabled={busy === g.id} autoFocus
                            onBlur={() => setChoosingRole(null)}
                            onChange={(e) => {
                              setChoosingRole(null);
                              const r = roles.find((x) => roleNamed(x.actions, roles) === e.target.value);
                              if (!r || e.target.value === roleLabel) return;
                              void handleChange(g, roleChange(r, roles), `${who} is now ${e.target.value}`);
                            }}
                            className="px-1 py-1 border border-gray-300 rounded bg-white disabled:opacity-50">
                            {roleLabel === 'Custom' && <option value="Custom" disabled>Custom</option>}
                            {roles.map((r) => {
                              const name = roleNamed(r.actions, roles) ?? r.name;
                              return <option key={r.name} value={name}>{name}</option>;
                            })}
                          </select>
                        ) : editable && roles.length > 0 && (
                          <button disabled={busy === g.id} aria-label={`Change the role of ${who}`}
                            onClick={() => setChoosingRole(g.id)}
                            className="px-2 py-1 border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50">Change role</button>
                        )}
                        {editable && (
                          <label className="flex items-center gap-1 text-gray-600">
                            <span>Expires</span>
                            <input type="date" aria-label={`Access for ${who} expires on`} value={day}
                              disabled={busy === g.id}
                              onChange={(e) => {
                                const at = expiryOf(e.target.value);
                                if (!at) return;
                                void handleChange(g, { expires_at: at }, `${who}'s access ends on ${e.target.value}`);
                              }}
                              className="px-1 py-1 border border-gray-300 rounded disabled:opacity-50" />
                          </label>
                        )}
                        {editable && day && (
                          <button disabled={busy === g.id} aria-label={`Clear the expiry for ${who}`}
                            onClick={() => { void handleChange(g, { expires_at: null }, `${who}'s access no longer expires`); }}
                            className="px-2 py-1 border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50">Clear</button>
                        )}
                        {pending && !declined(g) && g.target_entity_type === 'email' && (
                          <button disabled={busy === g.id} onClick={() => { void handleResend(g); }}
                            className="px-2 py-1 border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50">Resend</button>
                        )}
                        {!you && (
                          <button disabled={busy === g.id}
                            onClick={() => { void handleRevoke(g, pending ? `Invite to ${who} revoked` : `${who} no longer has access`); }}
                            className="px-2 py-1 border border-gray-300 rounded text-red-600 hover:bg-red-50 disabled:opacity-50">
                            {pending ? 'Revoke' : 'Remove'}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-gray-200" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-2 text-gray-500">or</span>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor={linkId} className="text-sm font-medium text-gray-700">Copy link</label>
            <p className="text-xs text-gray-500">Only people you invite can open this link. Anyone else who opens it is told it has not been shared with them and to ask you for an invitation.</p>
            <div className="flex gap-2">
              <input
                id={linkId}
                type="text"
                value={deepLink}
                readOnly
                className="flex-1 min-w-0 px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-md text-gray-600"
              />
              <button
                onClick={handleCopyLink}
                className="px-4 py-2 text-sm border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
              >
                Copy
              </button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
