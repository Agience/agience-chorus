/**
 * Connecting a source: a channel the person already gets (their mail, calendar, GitHub) brought into
 * their Inbox in one action. What may be connected comes from the types themselves (`ui.connect`):
 * each kind names the provider whose consent it needs and the scopes it reads, and kinds of one
 * provider are connected with one consent. Nothing here is written for one kind or one provider.
 *
 * The person picks a provider's kinds; Iris answers that provider's consent page (`connect_begin`),
 * with a PKCE challenge whose verifier stays in this tab. The provider sends the person back to
 * `/oauth/callback` with a code, and Iris exchanges it and writes, on the person's own delegation,
 * their credential, its authorizer and a source of each kind into their Inbox (`connect_finish`).
 * Each source then gets a timer that reads it (Lumen's `schedule_action`), which the person arms
 * with one approval at Origin (`api/armTimer`).
 *
 * Disconnect undoes it from any of the account's sources (`disconnect`): Iris revokes the token at
 * the provider, then deletes the credential, the authorizer, the sources and their timers, and, when
 * the person asks, what they brought in.
 */
import { getArtifact, getChildren } from '@/api/artifacts';
import { armTimer } from '@/api/armTimer';
import { proxyToolCall } from '@/api/mcp';
import type { Artifact } from '@/context/workspace/workspace.types';
import { getConnectableTypes } from '@/registry/content-types';

/** How often a connected source is read, in minutes. */
export const READ_EVERY_MINUTES = 2;

/** Where a provider sends the person back. */
export const CALLBACK_PATH = '/oauth/callback';

/** The type a connected source is. */
export const SOURCE_TYPE = 'application/vnd.agience.source+json';

/** One kind a person may connect, with the type it is a kind of. */
export interface ConnectableKind {
  contentType: string;
  kind: string;
  label: string;
  scopes: string[];
}

/** A provider and the kinds it gives, connected with one consent. */
export interface ConnectableProvider {
  provider: string;
  label: string;
  kinds: ConnectableKind[];
}

/** Every provider some type's kinds need, each with those kinds, in the order the types list them. */
export function connectableProviders(): ConnectableProvider[] {
  const byProvider = new Map<string, ConnectableProvider>();
  for (const type of getConnectableTypes()) {
    const spec = type.connect;
    if (!spec) continue;
    for (const k of spec.kinds ?? []) {
      const known = byProvider.get(k.provider) ?? {
        provider: k.provider, label: spec.providers?.[k.provider]?.label ?? k.provider, kinds: [],
      };
      known.kinds.push({ contentType: type.content_type, kind: k.kind, label: k.label, scopes: k.scopes ?? [] });
      byProvider.set(k.provider, known);
    }
  }
  return [...byProvider.values()];
}

/** What this tab keeps while the person is at the provider, under the consent's state. */
interface Pending {
  provider: string;
  label: string;
  kinds: ConnectableKind[];
  into: string;
  verifier: string;
}

const pendingKey = (state: string) => `connect_${state}`;

function base64url(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomText(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

function redirectUri(): string {
  return `${window.location.origin}${CALLBACK_PATH}`;
}

function answerOf(result: { content?: Array<{ text?: string }> }): Record<string, unknown> {
  const answer = JSON.parse(result.content?.[0]?.text ?? '{}') as Record<string, unknown>;
  if (typeof answer.error === 'string' && answer.error) throw new Error(answer.error);
  return answer;
}

/** Start connecting `kinds` of `provider` (named `label`) into collection `into`: answers the
 *  provider's consent page to send the person to. */
export async function beginConnect(provider: string, kinds: ConnectableKind[], into: string,
  label: string = provider): Promise<string> {
  const verifier = randomText();
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const state = randomText(16);
  const answer = answerOf(await proxyToolCall('connect_begin', {
    provider, scopes: kinds.flatMap((k) => k.scopes), redirect_uri: redirectUri(),
    code_challenge: challenge, state,
  }, 'iris'));
  if (typeof answer.url !== 'string' || !answer.url.startsWith('https://')) {
    throw new Error('Iris did not answer a consent page');
  }
  sessionStorage.setItem(pendingKey(state), JSON.stringify({ provider, label, kinds, into, verifier } satisfies Pending));
  return answer.url;
}

/** A source the connect wrote, and the timer that reads it. */
export interface ConnectedSource {
  source: string;
  title: string;
  timer: Artifact;
}

/** Finish a connect the provider sent back with `code` under `state`: Iris writes the sources, and
 *  each gets a timer. Answers them, each timer still to arm. */
export async function finishConnect(code: string, state: string): Promise<ConnectedSource[]> {
  const raw = sessionStorage.getItem(pendingKey(state));
  sessionStorage.removeItem(pendingKey(state));
  if (!raw) throw new Error('This connect was not started in this tab, or it has expired. Start it again.');
  const pending = JSON.parse(raw) as Pending;
  const answer = answerOf(await proxyToolCall('connect_finish', {
    provider: pending.provider, label: pending.label || pending.provider, code, code_verifier: pending.verifier, redirect_uri: redirectUri(),
    into: pending.into, kinds: pending.kinds.map((k) => ({ kind: k.kind, content_type: k.contentType, label: k.label })),
  }, 'iris'));
  const sources = Array.isArray(answer.sources) ? answer.sources as Array<{ id?: unknown; title?: unknown }> : [];
  const connected: ConnectedSource[] = [];
  for (const s of sources) {
    const source = String(s.id ?? '');
    const title = String(s.title ?? 'Source');
    if (!source) continue;
    const made = answerOf(await proxyToolCall('schedule_action', {
      workspace_id: pending.into, target_artifact_id: source, every_minutes: READ_EVERY_MINUTES,
      operation: 'read', title, inbox_to: pending.into,
    }, 'lumen'));
    connected.push({ source, title, timer: await getArtifact(String(made.timer_id ?? '')) as Artifact });
  }
  return connected;
}

/** Arm a connected source's timer with the person's approval: `confirm` agrees to what it reaches. */
export function armConnected(connected: ConnectedSource, confirm: (titles: string[]) => Promise<boolean>,
  allowHosted?: () => Promise<boolean>) {
  return armTimer(connected.timer, connected.title, confirm, allowHosted);
}

/** The sources in collection `into`, each `{id, title}`. */
export async function connectedSources(into: string): Promise<Array<{ id: string; title: string }>> {
  const children = await getChildren(into) as unknown as Artifact[];
  return children
    .filter((a) => a?.content_type === SOURCE_TYPE)
    .map((a) => {
      const ctx = typeof a.context === 'string' ? JSON.parse(a.context || '{}') : (a.context ?? {});
      return { id: String(a.id), title: String((ctx as { title?: unknown }).title ?? 'Source') };
    });
}

/** What a disconnect removed. */
export interface Disconnected {
  revoked: boolean;
  sources: string[];
  items: number;
}

/** Disconnect the account `sourceId` reads through; with `removeItems`, also what it brought in. */
export async function disconnectSource(sourceId: string, removeItems: boolean): Promise<Disconnected> {
  const answer = answerOf(await proxyToolCall('disconnect', { source_id: sourceId, remove_items: removeItems }, 'iris'));
  return { revoked: Boolean(answer.revoked), sources: (answer.sources as string[]) ?? [], items: Number(answer.items ?? 0) };
}
