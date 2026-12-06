/**
 * McpAppHost — MCP Apps-compliant iframe host component.
 *
 * Renders a `ui://` resource (HTML View) inside a sandboxed iframe and
 * implements the host side of the MCP Apps JSON-RPC protocol over postMessage.
 *
 * Spec: https://modelcontextprotocol.io/extensions/apps/overview (SEP-1865)
 */

import { forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Artifact } from '@/context/workspace/workspace.types';
import { ConfirmContext } from '@/context/dialog/ConfirmContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useWorkspaces } from '@/hooks/useWorkspaces';
import { useArtifactContent } from '@/hooks/useArtifactContent';
import { subscribeEvents } from '@/api/events';
import { proxyToolCall } from '@/api/mcp';
import { keyExpiry } from '@/api/apiKeys';
import { buildHostContext } from './hostContext';
import { buildCspMetaTag } from './csp';
import { isWebUrl } from './openLink';
import { getAgienceDragPayload } from '@/dnd/agienceDrag';
import { safeParseArtifactContext } from '@/utils/artifactContext';
import { CHAT_CONTENT_TYPE, OPERATOR_CONTENT_TYPE, TRANSFORM_CONTENT_TYPE } from '@/utils/content-type';
import { describeRefusals, holdStepGrants } from '@/api/stepGrants';
import { toast } from 'sonner';
import { getArtifact, invokeWithContext, listLinks } from '@/api/artifacts';
import { mergeViewContext } from './mergeViewContext';
import { notIn, textEntries, unique } from '@/display-state/lists';
import { getContentType } from '@/registry/content-types';

/** The document every view runs in: `public/view-host.html`, with its own CSP at the edge. */
export const VIEW_HOST = `${import.meta.env.BASE_URL}view-host.html`;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface McpAppHostProps {
  /** The artifact this view is rendering. */
  artifact: Artifact;
  /** The HTML content to render (fetched from a `ui://` resource). */
  html: string;
  /** The MCP server that owns this view (from presentation.json resource_server). */
  resourceServer?: string;
  /** Optional CSP metadata from the `_meta.ui.csp` resource field. */
  csp?: CspDomains;
  /** Callback when the view requests opening an artifact. */
  onOpenArtifact?: (artifact: Artifact) => void;
  /** Callback when the view requests opening a collection. */
  onOpenCollection?: (collectionId: string) => void;
  /** Callback when the view requests a picker modal. Host opens picker and posts result back. */
  onPickerRequest?: (params: PickerRequestParams) => void;
}

export interface PickerRequestParams {
  role: string;
  multi?: boolean;
  label?: string;
  /** The content types the choice may be (an argument's `x-content-types`); collections when absent. */
  content_types?: string[];
  /** Only what the person may do this to, e.g. `admin`: a key carries only what its maker may grant. */
  action?: string;
}

export interface CspDomains {
  connectDomains?: string[];
  resourceDomains?: string[];
  frameDomains?: string[];
  baseUriDomains?: string[];
}

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: Record<string, unknown>;
}

/** The hosted artifact's type: a key a view issues is of the type that view belongs to. */
function typeOf(artifact: Artifact): string {
  const ctx = safeParseArtifactContext(artifact.context) as Record<string, unknown>;
  return String(artifact.content_type ?? ctx.content_type ?? '');
}

/** Has the hosted artifact issued a token? Only a Key carries a `token_hash`. */
function hasToken(artifact: Artifact): boolean {
  const ctx = safeParseArtifactContext(artifact.context) as Record<string, unknown>;
  return Boolean(ctx.token_hash);
}

/** The job grant a timer's context records as the one it runs on (`job_grant.grant_id`). */
function recordedJobGrant(artifact: Artifact): string {
  const ctx = safeParseArtifactContext(artifact.context) as Record<string, unknown>;
  const grant = ctx.job_grant as { grant_id?: unknown } | undefined;
  return typeof grant?.grant_id === 'string' ? grant.grant_id : '';
}

/**
 * The hosted artifact's type as its view reads it: the type's label and the layout its `ui.record`
 * declares, passed through as served. A view that lays out named fields reads them from here.
 */
function hostedType(artifact: Artifact): { content_type?: string; label: string; record: unknown } {
  const def = getContentType(artifact);
  return { content_type: artifact.content_type, label: def.label, record: def.record ?? null };
}

/** An error as a person reads it: a refusal's own detail, never a transport's class name. */
function readableError(e: unknown): string {
  const detail = (e as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === 'string' && detail) return detail;
  if (e instanceof Error && e.message) return e.message;
  return String(e);
}

/** An item's title as the person knows it: its context's title, else its name; at most 200 characters. */
function itemTitle(doc: { context?: unknown; name?: unknown }): string {
  const c = safeParseArtifactContext(doc.context) as Record<string, unknown>;
  const title = typeof c.title === 'string' && c.title ? c.title : (typeof doc.name === 'string' ? doc.name : '');
  return title.trim().slice(0, 200);
}

/** The titles of the items a run reaches, in order, read in the person's session; `known` gives the ones
 *  already in hand. An item with no title, or one the person cannot read, shows as "Untitled item". */
async function reachTitles(ids: string[], known: Record<string, string>): Promise<string[]> {
  return Promise.all(ids.map(async (id) => {
    if (known[id]) return known[id];
    try {
      return itemTitle(await getArtifact(id)) || 'Untitled item';
    } catch {
      return 'Untitled item';
    }
  }));
}

/** The items a confirm grants access to, by title. */
function ReachList({ titles }: { titles: string[] }) {
  return (
    <ul className="max-h-48 list-disc overflow-auto pl-5 text-sm" aria-label="Items it reaches">
      {titles.map((t, i) => <li key={i}>{t}</li>)}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export interface PickerResult {
  artifact_id?: string;
  /** The `role` of the request it answers, so a view with several pickers knows which one. */
  role?: string;
  title?: string;
}

export interface McpAppHostHandle {
  sendPickerResult: (result: PickerResult) => void;
}

const McpAppHost = forwardRef<McpAppHostHandle, McpAppHostProps>(function McpAppHost({
  artifact,
  html,
  resourceServer,
  csp,
  onOpenArtifact,
  onOpenCollection,
  onPickerRequest,
}: McpAppHostProps, ref) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const dropWrapperRef = useRef<HTMLDivElement>(null);
  const [initialized, setInitialized] = useState(false);
  const { updateArtifact, createArtifact } = useWorkspace();
  const { activeWorkspaceId } = useWorkspaces();
  // Host-owned confirmation dialog. It renders in the host document, so the sandboxed view can
  // neither see nor click it. Absent (no DialogProvider above this host), credential tools refuse.
  const confirmDialog = useContext(ConfirmContext);
  const credentialRequestPending = useRef(false);
  // The context the view was given (at initialize), and after each save the one it wrote: the base
  // a save is merged against, so what an operator wrote meanwhile is kept (`mergeViewContext`).
  const viewContextBase = useRef<Record<string, unknown> | null>(null);
  const { content: resolvedContent } = useArtifactContent(artifact);
  // The event bridge below subscribes once per artifact; it reads the latest content here.
  const resolvedContentRef = useRef(resolvedContent);
  resolvedContentRef.current = resolvedContent;
  const hostedTypeRef = useRef(hostedType(artifact));
  hostedTypeRef.current = hostedType(artifact);

  // Assemble the HTML with CSP meta tag injected
  const srcdocHtml = buildCspMetaTag(csp) + html;

  // The view's document is `view-host.html`, loaded from this origin into the sandboxed frame:
  // a srcdoc frame would inherit the app page's CSP (`script-src 'self'`), which refuses every
  // view's inline scripts (BUG-007, 2026-11-10: timers could not be armed, Inbox items not
  // approved). The host page runs under its own path-scoped CSP; it says it is ready, and is sent
  // the view's HTML, CSP meta tag first, to become.
  useEffect(() => {
    function onReady(event: MessageEvent) {
      const frame = iframeRef.current?.contentWindow;
      if (!frame || event.source !== frame) return;
      if (event.data?.type !== 'agience/view-host/ready') return;
      // The frame's origin is opaque (no allow-same-origin), so it cannot be named as a target.
      frame.postMessage({ type: 'agience/view-host/render', html: srcdocHtml }, '*');
    }
    window.addEventListener('message', onReady);
    return () => window.removeEventListener('message', onReady);
  }, [srcdocHtml]);

  // Expose sendPickerResult to parent via ref
  // (defined after sendNotification — hoisted within closure)
  useImperativeHandle(ref, () => ({
    sendPickerResult(result: PickerResult) {
      iframeRef.current?.contentWindow?.postMessage(
        { jsonrpc: '2.0', method: 'ui/notifications/picker-result', params: result },
        '*',
      );
    },
  }));

  // ------ postMessage handler ------
  const handleMessage = useCallback(
    (event: MessageEvent) => {
      const iframe = iframeRef.current;
      if (!iframe || event.source !== iframe.contentWindow) return;

      const data = event.data;
      if (!data || data.jsonrpc !== '2.0') return;

      // JSON-RPC request (has `id` — expects response)
      if (typeof data.id === 'number') {
        handleRequest(data as JsonRpcRequest);
      }
      // JSON-RPC notification (no `id`)
      else if (typeof data.method === 'string') {
        handleNotification(data as JsonRpcNotification);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [artifact, resolvedContent, updateArtifact, createArtifact, activeWorkspaceId, onOpenArtifact, onOpenCollection, confirmDialog],
  );

  function sendResponse(id: number, result: unknown) {
    iframeRef.current?.contentWindow?.postMessage(
      { jsonrpc: '2.0', id, result },
      '*',
    );
  }

  function sendError(id: number, code: number, message: string) {
    iframeRef.current?.contentWindow?.postMessage(
      { jsonrpc: '2.0', id, error: { code, message } },
      '*',
    );
  }

  function sendNotification(method: string, params: Record<string, unknown>) {
    iframeRef.current?.contentWindow?.postMessage(
      { jsonrpc: '2.0', method, params },
      '*',
    );
  }

  function handleRequest(req: JsonRpcRequest) {
    switch (req.method) {
      case 'ui/initialize': {
        const hostContext = buildHostContext({
          artifact,
          workspaceId: activeWorkspaceId ?? '',
        });
        sendResponse(req.id, {
          protocolVersion: '2026-01-26',
          hostInfo: { name: 'agience', version: '0.1.0' },
          hostCapabilities: {
            openLinks: {},
            serverTools: {},
            logging: {},
          },
          hostContext,
        });
        setInitialized(true);

        // After initialize, send the artifact data as tool-result
        viewContextBase.current = safeParseArtifactContext(artifact.context) as Record<string, unknown>;
        sendNotification('ui/notifications/tool-result', {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                artifact_id: artifact.id,
                state: artifact.state,
                context: safeParseArtifactContext(artifact.context),
                content: resolvedContent,
                type: hostedType(artifact),
              }),
            },
          ],
        });
        break;
      }

      case 'tools/call': {
        handleToolCall(req);
        break;
      }

      case 'ui/open-link': {
        const url = (req.params as { url?: string })?.url;
        if (url) {
          // Check if it's an internal artifact/collection link
          if (url.startsWith('agience://artifact/') && onOpenArtifact) {
            // agience://artifact/ links have no navigation handler here; respond OK
            // without navigating.
          } else if (url.startsWith('agience://collection/') && onOpenCollection) {
            const collectionId = url.replace('agience://collection/', '');
            onOpenCollection(collectionId);
          } else if (isWebUrl(url)) {
            window.open(url, '_blank', 'noopener,noreferrer');
          } else {
            // javascript:, data:, blob:, file: and every other scheme stay closed.
            sendError(req.id, -32000, 'Only http and https links can be opened');
            break;
          }
          sendResponse(req.id, {});
        } else {
          sendError(req.id, -32000, 'Invalid URL');
        }
        break;
      }

      case 'ui/message':
      case 'ui/update-model-context':
      case 'ui/request-display-mode':
        // Acknowledged only — no host-side handling for these methods.
        sendResponse(req.id, {});
        break;

      case 'ping':
        sendResponse(req.id, {});
        break;

      case 'ui/resource-teardown':
        sendResponse(req.id, {});
        break;

      default:
        sendError(req.id, -32601, `Method not found: ${req.method}`);
    }
  }

  async function handleToolCall(req: JsonRpcRequest) {
    const params = req.params as { name?: string; arguments?: Record<string, unknown> } | undefined;
    const toolName = params?.name;
    const toolArgs = params?.arguments ?? {};

    if (!toolName) {
      sendError(req.id, -32602, 'Missing tool name');
      return;
    }

    // Handle platform tools that the host provides directly
    switch (toolName) {
      case 'update_artifact': {
        // A view edits the artifact it is hosted for and no other. The id is the host's, and it is
        // applied after the patch so a patch carrying its own `id` cannot redirect the write.
        const requestedId = toolArgs.id;
        if (requestedId !== undefined && requestedId !== null && String(requestedId) !== String(artifact.id)) {
          sendError(req.id, -32000, 'update_artifact is limited to the hosted artifact');
          return;
        }
        try {
          let patch = toolArgs.patch as Record<string, unknown> | undefined;
          if (patch && patch.context !== undefined && viewContextBase.current) {
            const fromView = safeParseArtifactContext(patch.context as string) as Record<string, unknown>;
            const stored = await getArtifact(String(artifact.id))
              .then((a) => safeParseArtifactContext((a as { context?: unknown }).context as string) as Record<string, unknown>)
              .catch(() => null);
            if (stored) {
              const merged = mergeViewContext(viewContextBase.current, stored, fromView);
              patch = { ...patch, context: typeof patch.context === 'string' ? JSON.stringify(merged) : merged };
            }
            viewContextBase.current = fromView;
          }
          if (patch) {
            await updateArtifact({ ...patch, id: artifact.id } as Parameters<typeof updateArtifact>[0]);
          }
          // A workflow holds its inline steps' grants (FR-007): the person makes the ones it lacks
          // as they save it. Each one Origin refuses is shown to them, with its step and the reason,
          // and the save's reply names it too, so the view can show it.
          let text = 'OK';
          if (patch && patch.context !== undefined && artifact.content_type === TRANSFORM_CONTENT_TYPE) {
            const saved = (typeof patch.context === 'string' ? safeParseArtifactContext(patch.context)
              : patch.context) as { run?: unknown };
            const wid = String(artifact.id);
            const links = await listLinks(wid).catch(() => ({}));
            const refused = await holdStepGrants(wid, saved?.run, links)
              .catch((e) => [{ id: wid, action: 'grant', reason: e instanceof Error ? e.message : String(e) }]);
            if (refused.length) {
              text = `Saved, but its steps were not given these grants:\n${describeRefusals(refused)}`;
              toast.error(text);
            }
          }
          sendResponse(req.id, { content: [{ type: 'text', text }] });
        } catch (e) {
          sendError(req.id, -32000, `Update failed: ${e}`);
        }
        return;
      }

      case 'create_artifact': {
        try {
          const newArtifact = await createArtifact((toolArgs as unknown) as Parameters<typeof createArtifact>[0]);
          sendResponse(req.id, {
            content: [{ type: 'text', text: JSON.stringify(newArtifact) }],
          });
        } catch (e) {
          sendError(req.id, -32000, `Create failed: ${e}`);
        }
        return;
      }

      // Credential tools. Each runs only after the user approves it in the host's own dialog, one
      // request at a time. A Key artifact issues its own token (Mantle's `token` stamp): the host
      // fills the hosted blank Key, or creates a new Key, with what the view names. The token is
      // shown once by the workspace's own dialog and never reaches the view, which gets the Key's
      // id, hint and context.
      case 'create_api_key': {
        if (!confirmDialog) {
          sendError(req.id, -32000, 'create_api_key needs the host confirmation dialog');
          return;
        }
        if (credentialRequestPending.current) {
          sendError(req.id, -32000, 'Another credential request is awaiting the user');
          return;
        }
        credentialRequestPending.current = true;
        try {
          const keyName = typeof toolArgs.name === 'string' && toolArgs.name ? toolArgs.name : 'Key';
          const collections = unique(textEntries(toolArgs.collections));
          const actions = unique(textEntries(toolArgs.actions));
          const expiresAt = keyExpiry(toolArgs.expires_at);
          const agent = typeof toolArgs.agent === 'string' ? toolArgs.agent.trim() : '';
          // The type the view issues, as the view names it.
          const keyType = typeof toolArgs.content_type === 'string' ? toolArgs.content_type.trim() : '';
          if (!keyType) {
            sendError(req.id, -32000, 'create_api_key needs the content_type of the key it issues');
            return;
          }
          if (!collections.length || !actions.length) {
            sendError(req.id, -32000, 'create_api_key needs the collections the key reaches and the actions it may take');
            return;
          }
          if (!expiresAt) {
            sendError(req.id, -32000, 'create_api_key needs expires_at: a time in the future');
            return;
          }
          // The titles the view shows its collections by, as the view names them.
          const titles = toolArgs.collection_titles && typeof toolArgs.collection_titles === 'object'
            ? toolArgs.collection_titles as Record<string, unknown> : {};
          const fields: Record<string, unknown> = {
            collections,
            collection_titles: titles,
            actions,
            expires_at: expiresAt,
            ...(agent ? { agent } : {}),
          };
          const approved = await confirmDialog.confirm({
            title: agent ? 'Create a key for this agent?' : 'Create a key?',
            description: `This artifact's view is asking to issue the key "${keyName}" with the settings below. Anyone holding it can act with them until it expires or the Key is archived.`,
            customContent: (
              <pre className="max-h-48 overflow-auto rounded bg-gray-50 p-2 text-xs">
                {JSON.stringify(fields, null, 2)}
              </pre>
            ),
            confirmLabel: 'Create key',
            tone: 'warn',
          });
          if (!approved) {
            sendError(req.id, -32000, 'The user declined to create a key');
            return;
          }
          let keyId: string;
          // A live hosted artifact of that type with no token yet is filled rather than another made.
          if (typeOf(artifact) === keyType && artifact.state !== 'archived' && !hasToken(artifact)) {
            const stored = safeParseArtifactContext(artifact.context) as Record<string, unknown>;
            const ok = await updateArtifact(
              { id: String(artifact.id), context: JSON.stringify({ ...stored, ...fields }) });
            if (!ok) {
              sendError(req.id, -32000, 'The key was not created');
              return;
            }
            keyId = String(artifact.id);
          } else {
            const created = await createArtifact({
              content_type: keyType,
              content: '',
              context: JSON.stringify({ content_type: keyType, title: keyName, ...fields }),
            });
            if (!created) {
              sendError(req.id, -32000, 'The key was not created');
              return;
            }
            keyId = String(created.id);
          }
          const record = await getArtifact(keyId);
          const context = safeParseArtifactContext(
            (record as { context?: unknown }).context as string) as Record<string, unknown>;
          sendResponse(req.id, {
            content: [{ type: 'text', text: JSON.stringify({
              id: keyId, hint: context.hint ?? null, expires_at: context.expires_at ?? null, context }) }],
          });
        } catch (e) {
          sendError(req.id, -32000, `The key was not created: ${readableError(e)}`);
        } finally {
          credentialRequestPending.current = false;
        }
        return;
      }

      // Timers run on a job grant the person approves at Origin (John, 2026-11-10, BUG-024 and
      // BUG-035): over what the timer reaches and nothing else, never its workspace. The host shows
      // that list, opens Origin's page on the person's click, and hands Lumen the grant's id; no
      // key is issued and none passes through here. Once armed, the grant's own delegation opens
      // the person's key for the items it lists, and for nothing else.
      case 'arm_timer': {
        if (!confirmDialog) {
          sendError(req.id, -32000, 'arm_timer needs the host confirmation dialog');
          return;
        }
        if (credentialRequestPending.current) {
          sendError(req.id, -32000, 'Another approval is awaiting the user');
          return;
        }
        const ctx = safeParseArtifactContext(artifact.context) as Record<string, unknown>;
        const title = typeof ctx.title === 'string' && ctx.title ? ctx.title : 'Timer';
        credentialRequestPending.current = true;
        try {
          // Before arming, nothing opens the person's key for Lumen (John, 2026-11-10): Lumen names
          // what it needs to read, and the host reads it here, in the person's own session.
          // Only the timer's own chain is read (the timer, its target, the transforms its steps
          // name), each found here from what was read before, and only the field Lumen parses
          // (`timer`, `run`): a need for anything else reads nothing and arms nothing.
          const timerKey = String(artifact.id ?? '');
          const contexts: Record<string, Record<string, unknown>> = {};
          const chain = (): Set<string> => {
            const ids = new Set<string>([timerKey]);
            const spec = (contexts[timerKey]?.timer ?? {}) as { target?: { artifact_id?: unknown } };
            const target = spec.target?.artifact_id;
            if (typeof target === 'string' && target) {
              ids.add(target);
              const steps = ((contexts[target]?.run ?? {}) as { steps?: unknown }).steps;
              for (const step of Array.isArray(steps) ? steps : []) {
                const s = (step ?? {}) as { transform_id?: unknown; operator_id?: unknown };
                if (typeof s.transform_id === 'string' && s.transform_id && !s.operator_id) ids.add(s.transform_id);
              }
            }
            return ids;
          };
          let reach: { resources?: unknown; error?: unknown; need?: unknown } = {};
          for (let round = 0; round < 4; round++) {
            const target = ((contexts[timerKey]?.timer ?? {}) as { target?: { artifact_id?: unknown } }).target?.artifact_id;
            const links = typeof target === 'string' && target ? await listLinks(target).catch(() => ({})) : {};
            const answer = await proxyToolCall('timer_reach', { timer_id: artifact.id, contexts, links }, 'lumen');
            reach = JSON.parse(answer.content?.[0]?.text ?? '{}') as typeof reach;
            const need = notIn(textEntries(reach.need), Object.keys(contexts));
            if (need.length === 0) break;
            const allowed = chain();
            const outside = need.find((id) => !allowed.has(id));
            if (outside) {
              reach = { error: `Lumen asked to read ${outside}, which this timer does not run; nothing was granted` };
              break;
            }
            for (const id of need) {
              const doc = id === timerKey ? artifact : await getArtifact(id);
              const ctxOf = safeParseArtifactContext(doc.context) as Record<string, unknown>;
              // A run block where the runner finds it: on the card, or under `transform` or `order`.
              const nested = (k: string) => ((ctxOf[k] ?? {}) as { run?: unknown }).run;
              contexts[id] = id === timerKey ? { timer: ctxOf.timer }
                : { run: ctxOf.run ?? nested('transform') ?? nested('order') };
            }
          }
          const resources = textEntries(reach.resources);
          const timerId = String(artifact.id ?? '');
          if (!timerId || !resources.includes(timerId)) {
            sendError(req.id, -32000, `Arming failed: ${typeof reach.error === 'string' ? reach.error
              : 'Lumen could not say what this timer reaches'}`);
            return;
          }
          const titles = await reachTitles(resources, { [timerId]: title });
          const approved = await confirmDialog.confirm({
            title: 'Arm this timer?',
            description: 'It will run on its schedule as you, reading, writing and running operations in '
              + 'these items and what they contain, and nowhere else, until you disarm it. You approve it '
              + 'at Origin, in the window that opens next.',
            customContent: <ReachList titles={titles} />,
            confirmLabel: 'Continue at Origin',
            tone: 'warn',
          });
          if (!approved) {
            sendError(req.id, -32000, 'You did not arm the timer');
            return;
          }
          const { approveTimerAtOrigin } = await import('@/api/jobGrants');
          const grantId = await approveTimerAtOrigin(timerId, resources, title);
          const armedAnswer = await proxyToolCall('arm_timer', { timer_id: timerId, job_grant: grantId }, 'lumen');
          const text = armedAnswer.content?.[0]?.text ?? '{}';
          const armed = JSON.parse(text) as { armed?: boolean; error?: string };
          if (!armed.armed) {
            sendError(req.id, -32000, `Arming failed: ${armed.error ?? 'Lumen did not arm it'}. The job grant `
              + 'you approved can be stopped from Origin\'s Passkeys page.');
            return;
          }
          sendResponse(req.id, {
            content: [{ type: 'text', text: JSON.stringify({ job_grant: grantId, resources }) }],
          });
        } catch (e) {
          sendError(req.id, -32000, `Arming failed: ${readableError(e)}`);
        } finally {
          credentialRequestPending.current = false;
        }
        return;
      }

      case 'disarm_timer': {
        const grantId = recordedJobGrant(artifact);
        if (!grantId) {
          sendError(req.id, -32000, 'This timer records no job grant to stop');
          return;
        }
        if (!confirmDialog) {
          sendError(req.id, -32000, 'disarm_timer needs the host confirmation dialog');
          return;
        }
        try {
          // It stops here at once; the grant is then stopped at Origin, where it was made.
          await proxyToolCall('disarm_timer', { timer_id: artifact.id }, 'lumen');
          const stop = await confirmDialog.confirm({
            title: 'Timer disarmed',
            description: 'It no longer runs. Stop the job grant it ran on at Origin too, so nothing can '
              + 'run on it again before it expires.',
            confirmLabel: 'Stop it at Origin',
            cancelLabel: 'Later',
            tone: 'warn',
          });
          let revoked = false;
          if (stop) {
            const ctx = safeParseArtifactContext(artifact.context) as Record<string, unknown>;
            const { revokeAtOrigin } = await import('@/api/jobGrants');
            await revokeAtOrigin(grantId, typeof ctx.title === 'string' ? ctx.title : 'Timer');
            revoked = true;
          }
          sendResponse(req.id, { content: [{ type: 'text', text: JSON.stringify({ disarmed: true, revoked }) }] });
        } catch (e) {
          sendError(req.id, -32000, `Disarming failed: ${readableError(e)}`);
        }
        return;
      }

      // Archiving a Key ends its token: the hosted Key, and no other.
      case 'delete_api_key': {
        if (!hasToken(artifact)) {
          sendError(req.id, -32000, 'delete_api_key is limited to a hosted Key');
          return;
        }
        if (!confirmDialog) {
          sendError(req.id, -32000, 'delete_api_key needs the host confirmation dialog');
          return;
        }
        if (credentialRequestPending.current) {
          sendError(req.id, -32000, 'Another credential request is awaiting the user');
          return;
        }
        credentialRequestPending.current = true;
        try {
          const approved = await confirmDialog.confirm({
            title: 'Revoke this key?',
            description: 'This archives the Key. Anything using its token stops working.',
            confirmLabel: 'Revoke key',
            tone: 'danger',
          });
          if (!approved) {
            sendError(req.id, -32000, 'The user declined to revoke the key');
            return;
          }
          const ok = await updateArtifact(
            { id: artifact.id, state: 'archived' } as Parameters<typeof updateArtifact>[0]);
          if (!ok) {
            sendError(req.id, -32000, 'The key was not revoked');
            return;
          }
          sendResponse(req.id, { content: [{ type: 'text', text: 'OK' }] });
        } catch (e) {
          sendError(req.id, -32000, `Revoking the key failed: ${readableError(e)}`);
        } finally {
          credentialRequestPending.current = false;
        }
        return;
      }

      // A Chat's question, answered from the person's own notes (BUG-036, 2026-11-10): Sage's
      // grounded `ask` (retrieval under the person's grants, cited extracts or a stated refusal) on
      // the delegation the app holds for Sage. No model answers; no other view may ask.
      case 'ask_notes': {
        if (artifact.content_type !== CHAT_CONTENT_TYPE) {
          sendError(req.id, -32000, 'ask_notes answers a Chat only');
          return;
        }
        const question = typeof toolArgs.question === 'string' ? toolArgs.question.trim() : '';
        if (!question || question.length > 2000) {
          sendError(req.id, -32602, 'Ask a question of at most 2000 characters');
          return;
        }
        try {
          const workspaceId = activeWorkspaceId || artifact.collection_id || undefined;
          const result = await proxyToolCall('ask', { question, ...(workspaceId ? { workspace_id: workspaceId } : {}) },
                                             'sage', workspaceId);
          sendResponse(req.id, result);
        } catch (e) {
          sendError(req.id, -32000, `Asking failed: ${readableError(e)}`);
        }
        return;
      }

      // A workflow's "Run now" on a one-shot grant (John, 2026-11-10): what the run reaches (the
      // workflow, its steps' operators, the items they link, read here in the person's session) is
      // shown, approved at Origin for this one run, and run by Lumen through the gateway on it.
      case 'run_now': {
        const ctxArg = toolArgs.context;
        if (!confirmDialog || !ctxArg || typeof ctxArg !== 'object' || Array.isArray(ctxArg)) {
          sendError(req.id, -32602, 'run_now takes the workflow\'s context');
          return;
        }
        if (credentialRequestPending.current) {
          sendError(req.id, -32000, 'Another approval is awaiting the user');
          return;
        }
        credentialRequestPending.current = true;
        try {
          const workflowId = String(artifact.id ?? '');
          const links = await listLinks(workflowId).catch(() => ({}));
          const answer = await proxyToolCall('workflow_reach', { workflow_id: workflowId, context: ctxArg, links }, 'lumen');
          const reach = JSON.parse(answer.content?.[0]?.text ?? '{}') as { resources?: unknown; error?: unknown };
          const resources = textEntries(reach.resources);
          if (!resources.includes(workflowId)) {
            sendError(req.id, -32000, `Running failed: ${typeof reach.error === 'string' ? reach.error
              : 'Lumen could not say what this run reaches'}`);
            return;
          }
          const title = String((ctxArg as Record<string, unknown>).title || 'Workflow');
          const titles = await reachTitles(resources, { [workflowId]: title });
          const approved = await confirmDialog.confirm({
            title: 'Run this workflow now?',
            description: 'It runs once, now, as you, reading, writing and running operations in these items '
              + 'and what they contain, and nowhere else. You approve this one run at Origin, in the window '
              + 'that opens next.',
            customContent: <ReachList titles={titles} />,
            confirmLabel: 'Continue at Origin',
            tone: 'warn',
          });
          if (!approved) {
            sendError(req.id, -32000, 'You did not run the workflow');
            return;
          }
          const { approveRunAtOrigin } = await import('@/api/jobGrants');
          const { job, grantId } = await approveRunAtOrigin(workflowId, resources, title);
          const result = await proxyToolCall('run_workflow_now',
            { workflow_id: workflowId, job, job_grant: grantId, context: ctxArg }, 'lumen');
          sendResponse(req.id, result);
        } catch (e) {
          sendError(req.id, -32000, `Running failed: ${readableError(e)}`);
        } finally {
          credentialRequestPending.current = false;
        }
        return;
      }

      // A workflow's "Run now" (BUG-044, 2026-11-10): invoked as the person, through Crystal, as a
      // timer's firing is, so each step reaches the persona that serves it. Only the view's own
      // artifact, with the context the view holds for it.
      case 'invoke_self': {
        const ctxArg = toolArgs.context;
        if (!ctxArg || typeof ctxArg !== 'object' || Array.isArray(ctxArg)) {
          sendError(req.id, -32602, 'invoke_self takes the workflow\'s context');
          return;
        }
        try {
          const result = await invokeWithContext(String(artifact.id ?? ''), ctxArg as Record<string, unknown>,
                                                 activeWorkspaceId || artifact.collection_id || undefined);
          const isMcp = result && typeof result === 'object' && Array.isArray((result as { content?: unknown }).content);
          sendResponse(req.id, isMcp ? result : { content: [{ type: 'text', text: JSON.stringify(result) }] });
        } catch (e) {
          sendError(req.id, -32000, `Running failed: ${readableError(e)}`);
        }
        return;
      }

      // What a workflow's steps are, by name (BUG-045, 2026-11-10): an operator's title, description
      // and input form are sealed under its owner's key, so the persona listing them showed each as
      // "Operator". Read here, in the person's session, for operators only, and only those fields.
      case 'describe_operators': {
        const ids = unique(textEntries(toolArgs.ids));
        if (ids.length === 0 || ids.length > 100) {
          sendError(req.id, -32602, 'describe_operators takes 1 to 100 operator ids');
          return;
        }
        const out: Record<string, { title: string; description: string; input_schema: unknown }> = {};
        await Promise.all(ids.map(async (id) => {
          try {
            const doc = await getArtifact(id);
            if (doc.content_type !== OPERATOR_CONTENT_TYPE) return;
            const c = safeParseArtifactContext(doc.context) as Record<string, unknown>;
            out[id] = {
              title: typeof c.title === 'string' ? c.title : '',
              description: typeof c.description === 'string' ? c.description.slice(0, 300) : '',
              input_schema: c.input_schema && typeof c.input_schema === 'object' ? c.input_schema : {},
            };
          } catch { /* one the person cannot read is left out */ }
        }));
        sendResponse(req.id, { content: [{ type: 'text', text: JSON.stringify({ operators: out }) }] });
        return;
      }

      // What a step links, by name (BUG-053, 2026-11-10: a step showed its evidence as an id): the
      // title of each item, read in the person's session, which the picker showed them when they
      // chose it. Title and type only, for items the person can read.
      case 'server_tools': {
        // A server artifact's view lists its tools: Iris relays tools/list for the hosted artifact
        // (the id is the host's, never the view's) and refuses any artifact that is not a server.
        try {
          const answer = await proxyToolCall(
            'call_mcp_server', { server_artifact_id: String(artifact.id), method: 'tools/list' }, 'iris');
          const text = answer.content?.[0]?.text ?? '{}';
          let refused: string | undefined;
          try { refused = (JSON.parse(text) as { error?: string }).error; } catch { refused = undefined; }
          if (refused) {
            sendError(req.id, -32000, refused);
            return;
          }
          sendResponse(req.id, { content: [{ type: 'text', text }] });
        } catch (e) {
          sendError(req.id, -32000, `Could not reach the server: ${e}`);
        }
        return;
      }
      case 'describe_items': {
        const ids = unique(textEntries(toolArgs.ids));
        if (ids.length === 0 || ids.length > 100) {
          sendError(req.id, -32602, 'describe_items takes 1 to 100 item ids');
          return;
        }
        const out: Record<string, { title: string; content_type: string }> = {};
        await Promise.all(ids.map(async (id) => {
          try {
            const doc = await getArtifact(id);
            out[id] = { title: itemTitle(doc), content_type: String(doc.content_type ?? '') };
          } catch { /* one the person cannot read is left out */ }
        }));
        sendResponse(req.id, { content: [{ type: 'text', text: JSON.stringify({ items: out }) }] });
        return;
      }

      default: {
        // A view calls the tools of the persona that served it (`resource_server`), as an MCP App
        // calls its own server. Without one, the call goes through the artifact's own `invoke`
        // operation, which its type declares. 2026-10-18: every call went to the artifact, and a
        // type that declares no `invoke` (Key, among others) failed every tool its view called.
        try {
          const result = await proxyToolCall(
            toolName,
            toolArgs,
            resourceServer || String(artifact.id ?? ''),
            activeWorkspaceId || undefined,
          );
          sendResponse(req.id, result);
        } catch (e) {
          sendError(req.id, -32000, `Tool call failed: ${readableError(e)}`);
        }
      }
    }
  }

  function handleNotification(notif: JsonRpcNotification) {
    switch (notif.method) {
      case 'ui/notifications/initialized':
        // View confirms initialization complete
        break;

      case 'ui/notifications/size-changed': {
        const { height } = (notif.params ?? {}) as { height?: number };
        if (height && iframeRef.current) {
          iframeRef.current.style.height = `${height}px`;
        }
        break;
      }

      case 'ui/open-picker': {
        const params = notif.params as unknown as PickerRequestParams;
        if (onPickerRequest) {
          onPickerRequest(params);
        }
        break;
      }

      case 'notifications/message':
        // Logging from the view
        console.debug('[McpApp]', notif.params);
        break;

      default:
        break;
    }
  }

  // ------ Lifecycle ------
  useEffect(() => {
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [handleMessage]);

  // Send host context updates when theme/dimensions change
  useEffect(() => {
    if (!initialized) return;
    const hostContext = buildHostContext({
      artifact,
      workspaceId: activeWorkspaceId ?? '',
    });
    sendNotification('ui/notifications/host-context-changed', hostContext as Record<string, unknown>);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artifact, activeWorkspaceId]);

  // Relay chat streaming events from the events WebSocket to the iframe
  useEffect(() => {
    if (!initialized) return;

    const unsub = subscribeEvents(
      {
        container_id: activeWorkspaceId ?? undefined,
        artifact_id: artifact.id,
        event_names: ['artifact.chat.*', 'artifact.updated'],
      },
      (evt) => {
        const payload = (evt.payload ?? {}) as Record<string, unknown>;
        if (evt.event === 'artifact.updated') {
          // A change made elsewhere (a timer recording its run) reaches the open view: read it again
          // and send it as at initialize; the merge base moves with it. One subscription per view,
          // shared with chat (2026-11-12: a second one per view slowed the first load).
          getArtifact(String(artifact.id))
            .then((a) => {
              const fresh = safeParseArtifactContext((a as { context?: unknown }).context as string) as Record<string, unknown>;
              viewContextBase.current = fresh;
              sendNotification('ui/notifications/tool-result', {
                content: [{ type: 'text', text: JSON.stringify({ artifact_id: artifact.id, context: fresh, content: resolvedContentRef.current, type: hostedTypeRef.current }) }],
              });
            })
            .catch(() => { /* the view keeps what it shows; the next open reads it again */ });
          return;
        }
        if (evt.event === 'artifact.chat.delta') {
          sendNotification('ui/notifications/chat-delta', payload);
        } else if (evt.event === 'artifact.chat.status') {
          sendNotification('ui/notifications/chat-status', payload);
        }
      },
    );

    return unsub;
  }, [initialized, artifact.id, activeWorkspaceId]);

  // ------ Drag-drop bridge ------
  // The iframe runs under sandbox="allow-scripts" (no allow-same-origin),
  // so DataTransfer can't cross the frame boundary natively. We forward
  // drag events from the host wrapper div to the iframe via postMessage.
  function getIframeRelativeCoords(e: React.DragEvent): { x: number; y: number } {
    const iframe = iframeRef.current;
    if (!iframe) return { x: e.clientX, y: e.clientY };
    const rect = iframe.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function handleDragEnter(e: React.DragEvent) {
    e.preventDefault();
    const payload = getAgienceDragPayload(e.dataTransfer);
    if (!payload) return;
    const coords = getIframeRelativeCoords(e);
    sendNotification('ui/notifications/drag-enter', { payload, ...coords } as Record<string, unknown>);
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    const payload = getAgienceDragPayload(e.dataTransfer);
    if (!payload) return;
    const coords = getIframeRelativeCoords(e);
    sendNotification('ui/notifications/drag-over', { payload, ...coords } as Record<string, unknown>);
  }

  function handleDragLeave(e: React.DragEvent) {
    const coords = getIframeRelativeCoords(e);
    sendNotification('ui/notifications/drag-leave', { ...coords } as Record<string, unknown>);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    const payload = getAgienceDragPayload(e.dataTransfer);
    if (!payload) return;
    const coords = getIframeRelativeCoords(e);
    sendNotification('ui/notifications/drag-drop', { payload, ...coords } as Record<string, unknown>);
  }

  return (
    <div
      ref={dropWrapperRef}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={{ width: '100%', height: '100%', position: 'relative' }}
    >
      <iframe
        // A new view is a new document: the frame reloads the host, which asks for it again.
        key={srcdocHtml}
        ref={iframeRef}
        src={VIEW_HOST}
        sandbox="allow-scripts"
        style={{ width: '100%', height: '100%', border: 'none', pointerEvents: 'auto' }}
        title="MCP App View"
      />
    </div>
  );
});

export default McpAppHost;
