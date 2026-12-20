/**
 * Sharing one artifact (FR-030): who has it, inviting a person (Origin shows what it holds before the invite is
 * sent), changing a member's role or expiry, resending and revoking. The desktop dialog (`ShareDialog`) and the
 * phone sheet (`phone/ShareSheet`) draw it each in their own layout, so the two never differ in what they do.
 */
import { useState, useCallback, useEffect } from 'react';
import { toast } from 'sonner';
import { describeParent, previewOf, resendInviteAtOrigin, type OriginPreview } from '@/api/authority';
import { getArtifact } from '@/api/artifacts';
import { createGrant, listRoles, type Role, deleteGrant, listGrants, markMembers, updateGrant, type Member } from '@/api/collections';
import { safeParseArtifactContext } from '@/utils/artifactContext';
import type { GrantUpdate, GrantResponse } from '@/api/types/grant';
import { errorDetailOf, inviteRefusal } from './shareText';
import { useAuth } from '@/hooks/useAuth';
import { forgetKeptMembers, keepMembers, keptMembersFor } from './keptMembers';
import { findPeople, personFromEmail, shareToPerson, type Person } from '@/api/people';

/** The shared item as the store holds it, loaded here, never a caller's name, with the actions the store allows
 *  this person on it, when it answered them. */
export interface SharedItem { title: string; contentType: string; isContainer: boolean; actions?: string[] }

function copy(text: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success('Link copied to clipboard'),
    () => toast.error('Failed to copy link'),
  );
}

/** The state and handlers of sharing `resourceId`, loaded while `open`. */
export function useShareState(open: boolean, resourceId: string) {
  const workspaceId = resourceId;
  const [item, setItem] = useState<SharedItem | 'loading' | 'missing'>('loading');
  const [parentNames, setParentNames] = useState<Record<string, string>>({});
  const workspaceName = typeof item === 'object' ? item.title : undefined;
  // The actions the store allows this person on the item, when it answered them.
  const held = typeof item === 'object' ? item.actions : undefined;
  const [email, setEmail] = useState('');
  // The roles offered are Mantle's; the first is chosen until the person picks another.
  const [roles, setRoles] = useState<Role[]>([]);
  const [role, setRole] = useState('');
  const [sending, setSending] = useState(false);
  // Shown in the dialog itself: a toast behind an open dialog can go unseen.
  const [inviteError, setInviteError] = useState<string | null>(null);
  // What Origin said it sent, for the last invite: the item and the address. Facet never holds an
  // invite's link.
  const [sentTo, setSentTo] = useState<{ email: string; resource_id?: string;
                                         resource_name?: string } | null>(null);
  // An invite the owner has asked for and not yet confirmed (review 14, M4).
  const [pendingTo, setPendingTo] = useState<string | null>(null);
  // The person record picked for it, when one was (Pharos architecture 59).
  const [pendingPerson, setPendingPerson] = useState<Person | null>(null);
  // The people whose records match what is typed, offered first.
  const [people, setPeople] = useState<Person[]>([]);
  // When the pending confirmation is a Resend: the invite it replaces. Resend is confirmed in the
  // same inline step as Send, never a native dialog, which can go unseen behind this one.
  const [resendOf, setResendOf] = useState<GrantResponse | null>(null);
  const [routeMismatch, setRouteMismatch] = useState(false);
  // What Origin holds about the item, for the owner to confirm (review 15, L4).
  const [preview, setPreview] = useState<OriginPreview | null>(null);
  const routeId = workspaceId;
  const [grants, setGrants] = useState<Member[] | 'loading' | 'hidden' | 'unread'>('loading');
  // False while the list shown is the one kept from the last open and the read since has not
  // answered: the dialog says so, since an invite accepted meanwhile still reads as pending.
  const [fresh, setFresh] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // The member row whose role is being chosen; the role shows as text otherwise.
  const [choosingRole, setChoosingRole] = useState<string | null>(null);
  const { user } = useAuth();
  // Origin's preview names the reader as You, and an item they made as made by you.
  const reader = { id: user?.id, name: user?.name };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listRoles()
      .then((got) => {
        if (cancelled) return;
        setRoles(got);
        setRole((r) => r || (got[0]?.name ?? ''));
      })
      .catch(() => { if (!cancelled) setRoles([]); });
    return () => { cancelled = true; };
  }, [open]);

  const deepLink = `${window.location.origin}/${workspaceId}`;

  const handleCopyLink = useCallback(() => copy(deepLink), [deepLink]);

  // Who has access is shown to whoever may manage it; anyone else is not offered the list. Each
  // read is kept, so the next open shows it at once while the list is read again.
  const viewerId = String(user?.id ?? '');
  const loadGrants = useCallback(() => {
    let cancelled = false;
    listGrants(workspaceId)
      .then((items) => markMembers(workspaceId, items).then(
        (marked) => { keepMembers(viewerId, workspaceId, marked); if (!cancelled) setGrants(marked); },
        () => { if (!cancelled) setGrants((g) => (Array.isArray(g) ? g : 'unread')); }),
      () => { forgetKeptMembers(viewerId, workspaceId); if (!cancelled) setGrants('hidden'); })
      .finally(() => { if (!cancelled) setFresh(true); });
    return () => { cancelled = true; };
  }, [workspaceId, viewerId]);

  // The dialog names the item from the store, by its id, when it opens (FR-030). A caller cannot put a
  // name in front of a different id; an id the store does not give this person is refused.
  useEffect(() => {
    if (!open || !workspaceId) return;
    let cancelled = false;
    setItem('loading');
    getArtifact(workspaceId)
      .then((a) => {
        if (cancelled) return;
        if (!a || String(a.id) !== String(workspaceId)
            && String((a as { root_id?: string }).root_id ?? '') !== String(workspaceId)) {
          setItem('missing');
          return;
        }
        const ctx = safeParseArtifactContext(a.context) as Record<string, unknown>;
        const contentType = String(ctx.content_type || (a as { content_type?: string }).content_type || '');
        setItem({ title: String(ctx.title || (a as { name?: string }).name || 'Untitled'), contentType,
                  isContainer: /collection|workspace/.test(contentType)
                    || Boolean((a as { has_children?: boolean }).has_children),
                  actions: Array.isArray(a.allowed_actions) ? a.allowed_actions : undefined });
      })
      .catch(() => { if (!cancelled) setItem('missing'); });
    return () => { cancelled = true; };
  }, [open, workspaceId]);

  // Who it inherits access from (FR-030): the parents Origin's preview names, by the title the store
  // gives each. Read-only: "blocked from" and the Admin switch are not offered here.
  useEffect(() => {
    if (!open || typeof item !== 'object') return;
    let cancelled = false;
    previewOf(workspaceId)
      .then(async (p) => {
        const names: Record<string, string> = {};
        for (const pid of p.parents ?? []) {
          try {
            const a = await getArtifact(pid);
            const ctx = safeParseArtifactContext(a.context) as Record<string, unknown>;
            names[pid] = String(ctx.title || (a as { name?: string }).name || pid);
          } catch { names[pid] = describeParent(p, pid); }
        }
        if (!cancelled) setParentNames(names);
      })
      .catch(() => { if (!cancelled) setParentNames({}); });
    return () => { cancelled = true; };
  }, [open, item, workspaceId]);

  useEffect(() => {
    if (!open) return;
    setSentTo(null);
    setPendingTo(null);
    setRouteMismatch(false);
    setPreview(null);
    setGrants(keptMembersFor(viewerId, workspaceId) ?? 'loading');
    setFresh(false);
    return loadGrants();
  }, [open, loadGrants, viewerId, workspaceId]);

  const handleRevoke = useCallback(async (grant: GrantResponse, what: string) => {
    setBusy(grant.id);
    try {
      await deleteGrant(grant);
      toast.success(what);
      loadGrants();
    } catch (err: unknown) {
      toast.error(errorDetailOf(err, 'Could not change access'));
    } finally {
      setBusy(null);
    }
  }, [loadGrants]);

  // A member's role or expiry, changed at Mantle on the person's proof, then the list read again.
  const handleChange = useCallback(async (grant: GrantResponse, updates: GrantUpdate, what: string) => {
    setBusy(grant.id);
    try {
      await updateGrant(grant, updates);
      toast.success(what);
      loadGrants();
    } catch (err: unknown) {
      toast.error(errorDetailOf(err, 'Could not change access'));
    } finally {
      setBusy(null);
    }
  }, [loadGrants]);

  const handleResend = useCallback(async (grant: GrantResponse) => {
    // Origin keeps only a digest of the address it mailed, so the owner names it again.
    const to = (grant.target_entity
      || window.prompt('Send this invite again to which email address?') || '').trim();
    if (!to) return;
    // The owner confirms Origin's preview of the item again (review 15), inline, as for Send.
    setInviteError(null);
    setPreview(null);
    setResendOf(grant);
    setPendingTo(to);
    previewOf(grant.resource_id || workspaceId)
      .then(setPreview)
      .catch((err: unknown) => {
        setPendingTo(null);
        setResendOf(null);
        toast.error(errorDetailOf(err, 'Origin could not show what it holds about this'));
      });
  }, [workspaceId]);

  const cancelPending = useCallback(() => {
    setPendingTo(null);
    setPendingPerson(null);
    setResendOf(null);
    setPreview(null);
  }, []);

  // The people whose records hold what is typed, read as it is typed.
  useEffect(() => {
    const text = email.trim();
    if (!open || !text || pendingTo) { setPeople([]); return; }
    let live = true;
    const t = setTimeout(() => {
      findPeople(text).then((found) => { if (live) setPeople(found); }, () => { if (live) setPeople([]); });
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [open, email, pendingTo]);

  // Ask Origin what it holds about the item, for the owner to confirm before anything is made.
  const askPreview = useCallback(() => {
    setPreview(null);
    previewOf(routeId)
      .then(setPreview)
      .catch((err: unknown) => {
        setPendingTo(null);
        setPendingPerson(null);
        toast.error(errorDetailOf(err, 'Origin could not show what it holds about this'));
      });
  }, [routeId]);

  // A person picked from the records: confirmed as an invite is, then shared to the person.
  const pickPerson = useCallback((person: Person) => {
    if (item === 'missing') {
      setRouteMismatch(true);
      return;
    }
    setRouteMismatch(false);
    setPendingPerson(person);
    setPendingTo(person.name);
    askPreview();
  }, [item, askPreview]);

  // The first step: check the route names this item, then ask the owner to confirm it by name.
  const handleInvite = useCallback(() => {
    if (!email.includes('@')) {
      toast.error('Pick a person, or enter an email address');
      return;
    }
    if (item === 'missing') {
      setRouteMismatch(true);
      toast.error("Couldn't load this artifact, so it can't be shared");
      return;
    }
    setRouteMismatch(false);
    setPendingPerson(null);
    setPendingTo(email.trim().toLowerCase());
    askPreview();
  }, [email, item, askPreview]);

  const handleConfirm = useCallback(async () => {
    const to = pendingTo;
    if (resendOf && to) {
      // A Resend: a new invite for the same address, made and mailed by Origin, and the old one
      // revoked there (round 13). Facet never holds the link.
      const target = resendOf.resource_id || routeId;
      if (!preview || preview.resource_id !== target) return;
      setInviteError(null);
      setSending(true);
      setBusy(resendOf.id);
      try {
        await resendInviteAtOrigin(resendOf, to, preview.preview);
        setPendingTo(null);
        setResendOf(null);
        setPreview(null);
        setSentTo({ email: to });
        loadGrants();
      } catch (err: unknown) {
        const why = errorDetailOf(err, 'Could not resend the invite');
        setInviteError(why);
        toast.error(why);
      } finally {
        setSending(false);
        setBusy(null);
      }
      return;
    }
    if (!to || !routeId || typeof item !== 'object') {
      setRouteMismatch(true);
      return;
    }
    if (!preview || preview.resource_id !== routeId) return;
    setInviteError(null);
    setSending(true);
    try {
      // A share to a person: to the record picked, or to a new record for the address typed, so the
      // next share finds them by name. Each grant or invite is made at Mantle on the person's proof;
      // an invite's address Mantle knows only by its digest, and Origin mails the link there. The
      // item is the one open in the route, named as the owner confirmed it; Origin echoes both and
      // puts them in its mail (review 14). Facet never shows the link.
      const person = pendingPerson ?? (user?.id ? await personFromEmail(to, String(user.id)) : null);
      const input = { resource_name: workspaceName || undefined, preview: preview.preview,
                      actions: roles.find((r) => r.name === role)?.actions ?? [] };
      const made = person
        ? await shareToPerson(routeId, person, input, Boolean(held?.includes('admin')))
        : [await createGrant(routeId, { ...input, grantee_type: 'invite', target_entity: to,
                                        target_entity_type: 'email' })];
      setEmail('');
      setPendingTo(null);
      setPendingPerson(null);
      setPreview(null);
      const echo = made.find((g) => g?.invite_echo)?.invite_echo;
      setSentTo({ email: echo?.email || person?.name || to, resource_id: echo?.resource_id,
                  resource_name: echo?.resource_name });
      loadGrants();
    } catch (err: unknown) {
      const why = inviteRefusal(err);
      setInviteError(why);
      toast.error(why);
    } finally {
      setSending(false);
    }
  }, [pendingTo, pendingPerson, resendOf, routeId, item, workspaceName, role, roles, loadGrants, preview, user, held]);

  // Whether this person may invite is their own Share on the item, as the store answered it with the
  // item: a Collaborator holds Share and invites, though the full list of grants is read only by the
  // item's creator or an admin of it. Only when the store gave no actions does a refused listing
  // stand for the answer.
  const mayNotShare = held ? !held.includes('share') : grants === 'hidden';

  // Who is listed, and how, is the resource's types' answer (the `members` op): a member, an
  // invite still waiting, or an invite its target declined.
  const members = Array.isArray(grants) ? grants : [];
  const declined = (g: Member) => g.mark === 'declined';
  return { people, pickPerson, pendingPerson, item, setItem, parentNames, setParentNames, workspaceName, email, setEmail, roles, setRoles, role, setRole, sending, setSending, inviteError, setInviteError, sentTo, setSentTo, pendingTo, setPendingTo, resendOf, setResendOf, routeMismatch, setRouteMismatch, preview, setPreview, routeId, grants, setGrants, fresh, setFresh, busy, setBusy, choosingRole, setChoosingRole, user, reader, deepLink, handleCopyLink, viewerId, loadGrants, handleRevoke, handleChange, handleResend, cancelPending, handleInvite, handleConfirm, held, mayNotShare, members, declined };
}
