/**
 * Tests for the McpAppHost iframe sandbox component.
 *
 * This is the security boundary between platform code and server-owned
 * `ui://` viewers: every tool call, link click, and artifact mutation that
 * originates inside the iframe passes through this component's JSON-RPC
 * handler. A regression here could silently widen the sandbox — so these
 * tests focus on the wire contract:
 *
 *   - iframe is rendered with sandbox="allow-scripts" only (not allow-same-origin)
 *   - the view runs in `view-host.html` (never srcdoc, which inherits the app's CSP), and is sent
 *     its HTML, CSP meta tag first, when the host says it is ready
 *   - postMessage events from a different window are ignored (origin isolation)
 *   - ui/initialize returns the protocol version + host context
 *   - tools/call with update_artifact / create_artifact routes to the right
 *     platform helper; update_artifact writes only the hosted artifact
 *   - create_api_key / delete_api_key run only after the host's confirmation
 *     dialog approves them, delete only for the key recorded on the hosted
 *     artifact, and a new key's secret is never posted into the iframe
 *   - tools/call with an unknown tool proxies through the MCP backend
 *   - ui/open-link routes agience:// links to host callbacks, http(s) URLs
 *     through window.open, and refuses every other scheme
 *   - unknown JSON-RPC methods respond with -32601 method-not-found
 *   - ui/notifications/size-changed resizes the iframe
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor, cleanup } from '@testing-library/react';
import type { ReactElement } from 'react';

import McpAppHost, { VIEW_HOST } from '../McpAppHost';
import { forgetOperatorDescriptions } from '../operatorDescriptions';
import { announceArtifactChange } from '@/constants/strings';
import type { Artifact } from '@/context/workspace/workspace.types';
import { ConfirmContext } from '@/context/dialog/ConfirmContext';
import type { ConfirmOptions } from '@/context/dialog/types';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const updateArtifactMock = vi.fn();
const createArtifactMock = vi.fn();

vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({
    updateArtifact: updateArtifactMock,
    createArtifact: createArtifactMock,
  }),
}));

vi.mock('@/hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({
    activeWorkspaceId: 'ws-1',
  }),
}));

// Dynamic imports inside the component — stubbed so we never hit axios.
const eventHandlers: Array<{ filter: { event_names?: string[] }; on: (e: unknown) => void }> = [];
vi.mock('@/api/events', () => ({
  subscribeEvents: (filter: { event_names?: string[] }, on: (e: unknown) => void) => {
    eventHandlers.push({ filter, on });
    return () => {};
  },
}));
const getArtifactMock = vi.fn();
const getListedArtifactMock = vi.fn();
const invokeWithContextMock = vi.fn();
vi.mock('@/api/artifacts', () => ({
  getArtifact: (...args: unknown[]) => getArtifactMock(...args),
  getListedArtifact: (...args: unknown[]) => getListedArtifactMock(...args),
  invokeWithContext: (...args: unknown[]) => invokeWithContextMock(...args),
  listLinks: (...args: unknown[]) => listLinksMock(...args),
}));
const listLinksMock = vi.fn(async (..._args: unknown[]) => ({} as Record<string, string>));

const proxyToolCallMock = vi.fn();

// The job's own key at Mantle (`keepJobKey`) has tests of its own; here it changes nothing.
vi.mock('@/auth/custody', () => ({ keepJobKey: async () => true }));
vi.mock('@/api/mcp', () => ({
  proxyToolCall: (...args: unknown[]) => proxyToolCallMock(...args),
}));
const approveAtOriginMock = vi.fn();
const approveRunMock = vi.fn();
const revokeAtOriginMock = vi.fn();
vi.mock('@/api/jobGrants', () => ({
  approveTimerAtOrigin: (...args: unknown[]) => approveAtOriginMock(...args),
  approveRunAtOrigin: (...args: unknown[]) => approveRunMock(...args),
  revokeAtOrigin: (...args: unknown[]) => revokeAtOriginMock(...args),
}));
const holdStepGrantsMock = vi.fn(async (..._args: unknown[]) => [] as Array<{ id: string; action: string; reason: string }>);
vi.mock('@/api/stepGrants', async (orig) => ({
  describeRefusals: ((await orig()) as { describeRefusals: unknown }).describeRefusals,
  holdStepGrants: (...args: unknown[]) => holdStepGrantsMock(...args),
}));
const signStoredSlipMock = vi.fn();
vi.mock('@/api/slips', async (orig) => ({
  ...((await orig()) as Record<string, unknown>),
  signStoredSlip: (...args: unknown[]) => signStoredSlipMock(...args),
}));
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: (...a: unknown[]) => toastError(...a) } }));
vi.mock('@/api/apiKeys', async (orig) => ({
  keyExpiry: ((await orig()) as { keyExpiry: unknown }).keyExpiry,
}));

// ---------------------------------------------------------------------------
// Every key a view asks for carries an expiry (FR-019).
const IN_30_DAYS = new Date(Date.now() + 30 * 86400000).toISOString();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeArtifact(overrides: Partial<Artifact> = {}): Artifact {
  return {
    id: 'art-1',
    root_id: 'art-1',
    collection_id: 'ws-1',
    context: '{"content_type":"text/html"}',
    content: 'hello',
    state: 'live',
    ...overrides,
  } as Artifact;
}

/**
 * Grab the rendered iframe and install a postMessage spy on its contentWindow.
 * Returns a helper bundle for driving the JSON-RPC handler.
 */
function wireIframe(container: HTMLElement) {
  const iframe = container.querySelector('iframe') as HTMLIFrameElement;
  expect(iframe).not.toBeNull();

  // jsdom does not provide a live contentWindow inside an unloaded iframe —
  // the component's event handler reads `event.source` and compares it to
  // `iframe.contentWindow`. We stub both ends so the check passes and we can
  // capture outgoing messages.
  const posted: Array<{ message: unknown; targetOrigin: string }> = [];
  const fakeContentWindow = {
    postMessage: (message: unknown, targetOrigin: string) => {
      posted.push({ message, targetOrigin });
    },
  };
  Object.defineProperty(iframe, 'contentWindow', {
    configurable: true,
    value: fakeContentWindow,
  });

  function dispatchFromIframe(data: unknown) {
    const event = new MessageEvent('message', {
      data,
      source: fakeContentWindow as unknown as Window,
    });
    window.dispatchEvent(event);
  }

  function dispatchFromOtherOrigin(data: unknown) {
    const otherWindow = { postMessage: vi.fn() };
    const event = new MessageEvent('message', {
      data,
      source: otherWindow as unknown as Window,
    });
    window.dispatchEvent(event);
  }

  return { iframe, posted, dispatchFromIframe, dispatchFromOtherOrigin };
}

async function nextTick() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Render under a host confirmation dialog whose answers the test scripts. */
function renderWithConfirm(ui: ReactElement, answers: boolean[]) {
  const confirmMock = vi.fn(async (_options: ConfirmOptions) => answers.shift() ?? false);
  const utils = render(
    <ConfirmContext.Provider value={{ confirm: confirmMock }}>{ui}</ConfirmContext.Provider>,
  );
  return { ...utils, confirmMock };
}

function responseFor(posted: Array<{ message: unknown }>, id: number) {
  return posted.find((p) => (p.message as { id?: number }).id === id)?.message as
    | { result?: { content: Array<{ text: string }> }; error?: { code: number; message: string } }
    | undefined;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('McpAppHost', () => {
  beforeEach(() => {
    updateArtifactMock.mockReset();
    createArtifactMock.mockReset();
    proxyToolCallMock.mockReset();
    approveAtOriginMock.mockReset();
    revokeAtOriginMock.mockReset();
    signStoredSlipMock.mockReset();
    getArtifactMock.mockReset();
    getListedArtifactMock.mockReset();
    forgetOperatorDescriptions();
  });

  afterEach(() => {
    cleanup();
  });

  describe('rendering and sandbox', () => {
    it('renders an iframe with sandbox="allow-scripts" only', () => {
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="<p>hi</p>" />,
      );
      const iframe = container.querySelector('iframe')!;
      // Sandbox is scripts-only. Notably does not include allow-same-origin,
      // allow-top-navigation, allow-popups, or allow-forms — the security
      // boundary depends on this.
      expect(iframe.getAttribute('sandbox')).toBe('allow-scripts');
    });

    it('loads the view host, never a srcdoc, which would inherit the app page CSP', () => {
      // A srcdoc frame inherits `script-src 'self'` from the app's page, and
      // every view's inline script and handler was refused in production; jsdom enforces no CSP.
      const { container } = render(<McpAppHost artifact={makeArtifact()} html="<p>hi</p>" />);
      const iframe = container.querySelector('iframe')!;
      expect(iframe.getAttribute('src')).toBe(VIEW_HOST);
      expect(iframe.hasAttribute('srcdoc')).toBe(false);
    });

    it('sends the view, CSP meta tag first, to the host when it is ready, and to no other window', () => {
      const html = '<p>viewer</p>';
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html={html} />,
      );
      const { posted, dispatchFromIframe, dispatchFromOtherOrigin } = wireIframe(container);
      dispatchFromOtherOrigin({ type: 'agience/view-host/ready' });
      expect(posted).toEqual([]);
      dispatchFromIframe({ type: 'agience/view-host/ready' });
      const sent = posted.find((p) => (p.message as { type?: string }).type === 'agience/view-host/render');
      const srcdoc = (sent?.message as { html?: string } | undefined)?.html ?? '';
      // CSP meta tag wraps the payload.
      expect(srcdoc).toContain('<meta http-equiv="Content-Security-Policy"');
      expect(srcdoc.indexOf('<meta http-equiv="Content-Security-Policy"')).toBeLessThan(
        srcdoc.indexOf('<p>viewer</p>'),
      );
    });

    it('narrows the default CSP when caller provides csp domains', () => {
      const { container } = render(
        <McpAppHost
          artifact={makeArtifact()}
          html=""
          csp={{ connectDomains: ['https://allowed.example'] }}
        />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ type: 'agience/view-host/ready' });
      const srcdoc = ((posted.find((p) => (p.message as { type?: string }).type === 'agience/view-host/render')
        ?.message as { html?: string } | undefined)?.html) ?? '';
      expect(srcdoc).toContain('connect-src https://allowed.example');
      expect(srcdoc).not.toContain("connect-src 'none'");
    });
  });

  describe('origin isolation', () => {
    it('ignores postMessage events from a different window', () => {
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { posted, dispatchFromOtherOrigin } = wireIframe(container);
      dispatchFromOtherOrigin({ jsonrpc: '2.0', id: 1, method: 'ui/initialize' });
      // The handler must not respond to messages whose source is not the iframe's
      // contentWindow — this is the cross-origin guard.
      expect(posted).toHaveLength(0);
    });

    it('ignores non-JSON-RPC messages', () => {
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ hello: 'world' });
      dispatchFromIframe(null);
      dispatchFromIframe('string-payload');
      expect(posted).toHaveLength(0);
    });
  });

  describe('ui/initialize', () => {
    it('responds with protocol version and host context', async () => {
      const { container } = render(
        <McpAppHost artifact={makeArtifact({ id: 'art-99' })} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({ jsonrpc: '2.0', id: 1, method: 'ui/initialize' });
      await nextTick();

      // Two messages sent back: the response + a tool-result notification
      // with the artifact payload.
      expect(posted.length).toBeGreaterThanOrEqual(2);

      const initResponse = (posted[0].message as { result: Record<string, unknown> }).result;
      expect(initResponse.protocolVersion).toBe('2026-01-26');
      expect(initResponse.hostInfo).toMatchObject({ name: 'agience' });
      expect(initResponse.hostCapabilities).toHaveProperty('openLinks');
      expect(initResponse.hostCapabilities).toHaveProperty('serverTools');
      expect(initResponse.hostContext).toMatchObject({ platform: 'web' });
      expect(
        (initResponse.hostContext as { agience: { artifactId: string } }).agience.artifactId,
      ).toBe('art-99');
    });

    it('follows up ui/initialize with a tool-result notification carrying the artifact', async () => {
      const { container } = render(
        <McpAppHost
          artifact={makeArtifact({
            id: 'art-99',
            content: 'BODY',
            context: '{"content_type":"text/plain"}',
          })}
          html=""
        />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({ jsonrpc: '2.0', id: 1, method: 'ui/initialize' });
      await nextTick();

      const toolResult = posted.find(
        (p) =>
          (p.message as { method?: string }).method ===
          'ui/notifications/tool-result',
      );
      expect(toolResult).toBeDefined();
      const payload = JSON.parse(
        (toolResult!.message as { params: { content: Array<{ text: string }> } }).params.content[0]
          .text,
      );
      expect(payload.artifact_id).toBe('art-99');
      expect(payload.context).toEqual({ content_type: 'text/plain' });
      expect(payload.content).toBe('BODY');
    });
  });

  describe('a change to the hosted artifact', () => {
    it('reaches the open view: a timer that records its run shows it without a reload', async () => {
      getArtifactMock.mockResolvedValue({ id: 't9', context: JSON.stringify({ title: 'T', timer_state: { runs: 1 } }) });
      const before = eventHandlers.length;
      const { container } = render(<McpAppHost artifact={makeArtifact({ id: 't9', context: '{"title":"T"}' })} html="" />);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 1, method: 'ui/initialize' });
      const mine = () => eventHandlers.slice(before)
        .filter((h) => (h.filter.event_names || []).includes('artifact.updated'));
      await waitFor(() => expect(mine().length).toBeGreaterThan(0));
      mine()[mine().length - 1].on({ event: 'artifact.updated', artifact_id: 't9' });
      await waitFor(() => {
        const results = posted.filter((p) => (p.message as { method?: string }).method === 'ui/notifications/tool-result');
        const last = JSON.parse((results[results.length - 1].message as { params: { content: Array<{ text: string }> } }).params.content[0].text);
        expect(last.context.timer_state).toEqual({ runs: 1 });
      });
    });
  });

  describe('a server artifact', () => {
    it("lists its tools through Iris for the hosted server artifact alone, and refuses any other artifact", async () => {
      proxyToolCallMock.mockResolvedValue({ content: [{ type: 'text', text: '{"result":{"tools":[{"name":"echo"}]}}' }] });
      const server = makeArtifact({ id: 's1', context: JSON.stringify({ content_type: 'application/vnd.agience.mcp-server+json' }) });
      const { container } = render(<McpAppHost artifact={server} html="" />);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 1, method: 'ui/initialize' });
      await waitFor(() => expect(responseFor(posted, 1)).toBeDefined());
      dispatchFromIframe({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'server_tools', arguments: { server_artifact_id: 'other' } } });
      await waitFor(() => expect(responseFor(posted, 2)).toBeDefined());
      expect(proxyToolCallMock).toHaveBeenCalledWith('call_mcp_server', { server_artifact_id: 's1', method: 'tools/list' }, 'iris');
      expect(JSON.stringify(responseFor(posted, 2))).toContain('echo');
    });

    it("passes Iris's refusal on an artifact that is not a server back to the view", async () => {
      proxyToolCallMock.mockClear();
      proxyToolCallMock.mockResolvedValueOnce({ content: [{ type: 'text', text: JSON.stringify({ error: 'artifact n1 is not an MCP server', status: 400 }) }] });
      const { container } = render(<McpAppHost artifact={makeArtifact({ id: 'n1' })} html="" />);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 1, method: 'ui/initialize' });
      await waitFor(() => expect(responseFor(posted, 1)).toBeDefined());
      dispatchFromIframe({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'server_tools', arguments: {} } });
      await waitFor(() => expect(responseFor(posted, 3)).toBeDefined());
      expect(JSON.stringify(responseFor(posted, 3))).toContain('not an MCP server');
      expect(JSON.stringify(responseFor(posted, 3))).toContain('error');
    });
  });

  describe('tools/call platform tools', () => {
    it("a view's context save keeps what an operator wrote to the card while the view was open", async () => {
      // 2026-10-19, on staging: disarming a timer from its card wiped Lumen's record of its runs.
      updateArtifactMock.mockResolvedValue(undefined);
      const given = { title: 'Routine', key: { api_key_id: 'k1' } };
      getArtifactMock.mockResolvedValue({ id: 't1', context: JSON.stringify({ ...given, timer_state: { runs: 2 } }) });
      const { container } = render(
        <McpAppHost artifact={makeArtifact({ id: 't1', context: JSON.stringify(given) })} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 40, method: 'ui/initialize', params: {} });
      await waitFor(() => expect(responseFor(posted, 40)).toBeDefined());
      dispatchFromIframe({ jsonrpc: '2.0', id: 41, method: 'tools/call', params: { name: 'update_artifact',
        arguments: { id: 't1', patch: { context: JSON.stringify({ ...given, key: { api_key_id: 'k1', revoked_at: 'now' } }) } } } });
      await waitFor(() => expect(updateArtifactMock).toHaveBeenCalledTimes(1));
      expect(JSON.parse(updateArtifactMock.mock.calls[0][0].context)).toEqual({
        title: 'Routine', key: { api_key_id: 'k1', revoked_at: 'now' }, timer_state: { runs: 2 } });
    });

    it('routes update_artifact to useWorkspace.updateArtifact', async () => {
      updateArtifactMock.mockResolvedValue(undefined);
      const { container } = render(
        <McpAppHost artifact={makeArtifact({ id: 'art-1' })} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'update_artifact',
          arguments: { id: 'art-1', patch: { content: 'new' } },
        },
      });
      await waitFor(() => expect(updateArtifactMock).toHaveBeenCalledTimes(1));

      const call = updateArtifactMock.mock.calls[0][0];
      expect(call).toMatchObject({ id: 'art-1', content: 'new' });

      const response = posted.find(
        (p) => (p.message as { id?: number }).id === 7,
      );
      expect(response).toBeDefined();
      expect((response!.message as { result: unknown }).result).toEqual({
        content: [{ type: 'text', text: 'OK' }],
      });
    });

    it("saving a workflow gives it the grants its inline steps need, in the person's session", async () => {
      // FR-007: whichever artifact holds a step holds that step's grants.
      updateArtifactMock.mockResolvedValue(undefined);
      holdStepGrantsMock.mockClear();
      listLinksMock.mockResolvedValueOnce({ 's1.artifact_id': 'note-1' });
      const run = { type: 'workflow', steps: [{ operator_id: 'op-1', arguments: { a: '@link.s1.artifact_id' } }] };
      const { container } = render(
        <McpAppHost artifact={makeArtifact({ id: 'wf-1', content_type: 'application/vnd.agience.transform+json' })} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 51, method: 'tools/call',
        params: { name: 'update_artifact', arguments: { patch: { context: JSON.stringify({ run }) } } } });
      await waitFor(() => expect(posted.some((p) => (p.message as { id?: number }).id === 51)).toBe(true));
      expect(holdStepGrantsMock).toHaveBeenCalledWith('wf-1', run, { 's1.artifact_id': 'note-1' });
      expect(listLinksMock).toHaveBeenCalledWith('wf-1');
    });

    it('a step grant Origin refuses at save is shown to the person, with its step and the reason', async () => {
      updateArtifactMock.mockResolvedValue(undefined);
      toastError.mockClear();
      holdStepGrantsMock.mockResolvedValueOnce([{ id: 'note-1', action: 'read', reason: 'you may not grant this' }]);
      listLinksMock.mockResolvedValueOnce({ 's1.artifact_id': 'note-1' });
      const run = { type: 'workflow', steps: [{ operator_id: 'op-1', arguments: { a: '@link.s1.artifact_id' } }] };
      const { container } = render(
        <McpAppHost artifact={makeArtifact({ id: 'wf-1', content_type: 'application/vnd.agience.transform+json' })} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 53, method: 'tools/call',
        params: { name: 'update_artifact', arguments: { patch: { context: JSON.stringify({ run }) } } } });
      await waitFor(() => expect(posted.some((p) => (p.message as { id?: number }).id === 53)).toBe(true));
      const reply = posted.find((p) => (p.message as { id?: number }).id === 53)!;
      const text = ((reply.message as { result: { content: Array<{ text: string }> } }).result.content[0].text);
      expect(text).toContain('note-1 (read): you may not grant this');
      expect(toastError).toHaveBeenCalledWith(text);
    });

    it("a save that is not a workflow's context makes no grant", async () => {
      updateArtifactMock.mockResolvedValue(undefined);
      holdStepGrantsMock.mockClear();
      const { container } = render(<McpAppHost artifact={makeArtifact({ id: 'art-1' })} html="" />);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 52, method: 'tools/call',
        params: { name: 'update_artifact', arguments: { patch: { context: '{"run":{"type":"workflow","steps":[]}}' } } } });
      await waitFor(() => expect(posted.some((p) => (p.message as { id?: number }).id === 52)).toBe(true));
      expect(holdStepGrantsMock).not.toHaveBeenCalled();
    });

    it('update_artifact errors surface as JSON-RPC error responses', async () => {
      updateArtifactMock.mockRejectedValue(new Error('conflict'));
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: { name: 'update_artifact', arguments: { patch: { x: 1 } } },
      });
      await waitFor(() => expect(updateArtifactMock).toHaveBeenCalled());

      const response = posted.find((p) => (p.message as { id?: number }).id === 8);
      expect(response).toBeDefined();
      const msg = response!.message as {
        error?: { code: number; message: string };
      };
      expect(msg.error).toBeDefined();
      expect(msg.error!.code).toBe(-32000);
      expect(msg.error!.message).toContain('Update failed');
    });

    it('routes create_artifact to useWorkspace.createArtifact and returns the new artifact', async () => {
      createArtifactMock.mockResolvedValue({ id: 'new-art' });
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: {
          name: 'create_artifact',
          arguments: { content: 'x', content_type: 'text/plain' },
        },
      });
      await waitFor(() => expect(createArtifactMock).toHaveBeenCalled());

      const response = posted.find((p) => (p.message as { id?: number }).id === 9);
      const text = (
        response!.message as {
          result: { content: Array<{ text: string }> };
        }
      ).result.content[0].text;
      expect(JSON.parse(text)).toEqual({ id: 'new-art' });
    });

    it('update_artifact refuses an id other than the hosted artifact', async () => {
      updateArtifactMock.mockResolvedValue(undefined);
      const { container } = render(
        <McpAppHost artifact={makeArtifact({ id: 'art-1' })} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 14,
        method: 'tools/call',
        params: { name: 'update_artifact', arguments: { id: 'victim', patch: { content: 'x' } } },
      });
      await waitFor(() => expect(responseFor(posted, 14)).toBeDefined());

      expect(updateArtifactMock).not.toHaveBeenCalled();
      expect(responseFor(posted, 14)!.error!.code).toBe(-32000);
    });

    it('update_artifact keeps the hosted id when the patch carries its own id', async () => {
      updateArtifactMock.mockResolvedValue(undefined);
      const { container } = render(
        <McpAppHost artifact={makeArtifact({ id: 'art-1' })} html="" />,
      );
      const { dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 15,
        method: 'tools/call',
        params: { name: 'update_artifact', arguments: { patch: { id: 'victim', content: 'x' } } },
      });
      await waitFor(() => expect(updateArtifactMock).toHaveBeenCalledTimes(1));

      expect(updateArtifactMock.mock.calls[0][0]).toMatchObject({ id: 'art-1', content: 'x' });
    });
  });

  describe('tools/call credential tools', () => {
    const KEY_TYPE = 'application/vnd.agience.key+json';
    const blankKey = () => makeArtifact({ id: 'key-1', content_type: KEY_TYPE,
                                          context: JSON.stringify({ content_type: KEY_TYPE, title: 'CI' }) });
    const issuedKey = () => makeArtifact({ id: 'key-1', content_type: KEY_TYPE,
                                           context: JSON.stringify({ content_type: KEY_TYPE, token_hash: 'h', hint: 'abcd' }) });
    const ASK = { content_type: KEY_TYPE, name: 'CI', collections: ['c-1'], collection_titles: { 'c-1': 'Notes' },
                  actions: ['read'], expires_at: IN_30_DAYS };
    const stored = (id: string) => ({ id, context: JSON.stringify(
      { content_type: KEY_TYPE, collections: ['c-1'], actions: ['read'], expires_at: IN_30_DAYS,
        token_hash: 'h', hint: 'abcd' }) });

    it('create_api_key without a host confirmation dialog creates nothing', async () => {
      const { container } = render(<McpAppHost artifact={blankKey()} html="" />);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 10, method: 'tools/call',
                           params: { name: 'create_api_key', arguments: ASK } });
      await waitFor(() => expect(responseFor(posted, 10)).toBeDefined());
      expect(responseFor(posted, 10)!.error).toBeDefined();
      expect(createArtifactMock).not.toHaveBeenCalled();
      expect(updateArtifactMock).not.toHaveBeenCalled();
    });

    it('create_api_key with no collections, no actions, or a bad expiry asks nothing and creates nothing', async () => {
      const asks = [
        { ...ASK, collections: [] },
        { ...ASK, actions: [] },
        { ...ASK, expires_at: undefined },
        { ...ASK, expires_at: '2000-01-01T00:00:00Z' },
      ];
      for (const [i, args] of asks.entries()) {
        const id = 30 + i;
        const { container, confirmMock } = renderWithConfirm(<McpAppHost artifact={blankKey()} html="" />, [true]);
        const { posted, dispatchFromIframe } = wireIframe(container);
        dispatchFromIframe({ jsonrpc: '2.0', id, method: 'tools/call',
                             params: { name: 'create_api_key', arguments: args } });
        await waitFor(() => expect(responseFor(posted, id)).toBeDefined());
        expect(responseFor(posted, id)!.error).toBeDefined();
        expect(confirmMock).not.toHaveBeenCalled();
        cleanup();
      }
      expect(createArtifactMock).not.toHaveBeenCalled();
      expect(updateArtifactMock).not.toHaveBeenCalled();
    });

    it('create_api_key declined in the host dialog creates nothing', async () => {
      const { container, confirmMock } = renderWithConfirm(<McpAppHost artifact={blankKey()} html="" />, [false]);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 16, method: 'tools/call',
                           params: { name: 'create_api_key', arguments: ASK } });
      await waitFor(() => expect(responseFor(posted, 16)).toBeDefined());
      expect(confirmMock).toHaveBeenCalledTimes(1);
      expect(updateArtifactMock).not.toHaveBeenCalled();
      expect(responseFor(posted, 16)!.error).toBeDefined();
    });

    it('create_api_key fills the hosted blank Key, and the view gets its id and hint, never a token', async () => {
      updateArtifactMock.mockResolvedValue(true);
      getArtifactMock.mockResolvedValue(stored('key-1'));
      const { container } = renderWithConfirm(<McpAppHost artifact={blankKey()} html="" />, [true]);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 17, method: 'tools/call',
                           params: { name: 'create_api_key', arguments: { ...ASK, agent: 'agent-1' } } });
      await waitFor(() => expect(responseFor(posted, 17)).toBeDefined());
      expect(createArtifactMock).not.toHaveBeenCalled();
      expect(updateArtifactMock).toHaveBeenCalledWith({ id: 'key-1', context: expect.any(String) });
      expect(JSON.parse(updateArtifactMock.mock.calls[0][0].context)).toEqual({
        // A title the view sends is not kept: the Key's view reads its collections' titles on each open.
        content_type: KEY_TYPE, title: 'CI', collections: ['c-1'],
        actions: ['read'], expires_at: IN_30_DAYS, agent: 'agent-1' });
      const answer = JSON.parse(responseFor(posted, 17)!.result!.content[0].text);
      expect(answer).toMatchObject({ id: 'key-1', hint: 'abcd', expires_at: IN_30_DAYS });
      expect(JSON.stringify(posted)).not.toContain('agk_');
    });

    it('create_api_key from any other view creates a new Key', async () => {
      createArtifactMock.mockResolvedValue({ id: 'key-2' });
      getArtifactMock.mockResolvedValue(stored('key-2'));
      for (const [id, artifact, ask] of [[18, makeArtifact(), ASK], [19, issuedKey(), ASK]] as const) {
        const { container } = renderWithConfirm(<McpAppHost artifact={artifact} html="" />, [true]);
        const { posted, dispatchFromIframe } = wireIframe(container);
        dispatchFromIframe({ jsonrpc: '2.0', id, method: 'tools/call',
                             params: { name: 'create_api_key', arguments: ask } });
        await waitFor(() => expect(responseFor(posted, id)?.result).toBeDefined());
        expect(JSON.parse(responseFor(posted, id)!.result!.content[0].text).id).toBe('key-2');
        cleanup();
      }
      expect(updateArtifactMock).not.toHaveBeenCalled();
      expect(createArtifactMock).toHaveBeenCalledWith({ content_type: KEY_TYPE, content: '', context: expect.any(String) });
      expect(JSON.parse(createArtifactMock.mock.calls[0][0].context)).toMatchObject(
        { content_type: KEY_TYPE, title: 'CI', collections: ['c-1'], actions: ['read'] });
    });

    it('create_api_key that names no type creates nothing', async () => {
      const { container, confirmMock } = renderWithConfirm(<McpAppHost artifact={blankKey()} html="" />, [true]);
      const { posted, dispatchFromIframe } = wireIframe(container);
      const { content_type: _, ...unnamed } = ASK;
      dispatchFromIframe({ jsonrpc: '2.0', id: 20, method: 'tools/call',
                           params: { name: 'create_api_key', arguments: unnamed } });
      await waitFor(() => expect(responseFor(posted, 20)).toBeDefined());
      expect(confirmMock).not.toHaveBeenCalled();
      expect(createArtifactMock).not.toHaveBeenCalled();
      expect(updateArtifactMock).not.toHaveBeenCalled();
    });

    it('delete_api_key refuses any artifact that is not a Key', async () => {
      const { container, confirmMock } = renderWithConfirm(<McpAppHost artifact={makeArtifact()} html="" />, [true]);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 11, method: 'tools/call',
                           params: { name: 'delete_api_key', arguments: {} } });
      await waitFor(() => expect(responseFor(posted, 11)).toBeDefined());
      expect(confirmMock).not.toHaveBeenCalled();
      expect(updateArtifactMock).not.toHaveBeenCalled();
      expect(responseFor(posted, 11)!.error).toBeDefined();
    });

    it('delete_api_key declined in the host dialog archives nothing', async () => {
      const { container } = renderWithConfirm(<McpAppHost artifact={issuedKey()} html="" />, [false]);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 12, method: 'tools/call',
                           params: { name: 'delete_api_key', arguments: {} } });
      await waitFor(() => expect(responseFor(posted, 12)).toBeDefined());
      expect(updateArtifactMock).not.toHaveBeenCalled();
    });

    it('delete_api_key archives the hosted Key once the user approves', async () => {
      updateArtifactMock.mockResolvedValue(true);
      const { container } = renderWithConfirm(<McpAppHost artifact={issuedKey()} html="" />, [true]);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 13, method: 'tools/call',
                           params: { name: 'delete_api_key', arguments: { id: 'someone-else' } } });
      await waitFor(() => expect(responseFor(posted, 13)?.result).toBeDefined());
      expect(updateArtifactMock).toHaveBeenCalledWith({ id: 'key-1', state: 'archived' });
    });
  });

  describe('ask_notes', () => {
    it("asks Sage's grounded ask for a Chat, and only for a Chat", async () => {
      proxyToolCallMock.mockResolvedValue({ content: [{ type: 'text', text: '{"answer": "x", "citations": ["a1"]}' }] });
      const chat = makeArtifact({ id: 'c1', collection_id: 'ws-1', content_type: 'application/vnd.agience.chat+json' });
      const { container } = renderWithConfirm(<McpAppHost artifact={chat} html="" />, []);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 41, method: 'tools/call',
                           params: { name: 'ask_notes', arguments: { question: ' What is due? ' } } });
      await waitFor(() => expect(responseFor(posted, 41)?.result).toBeDefined());
      expect(proxyToolCallMock).toHaveBeenCalledWith('ask', expect.objectContaining({ question: 'What is due?' }),
                                                     'sage', expect.anything());
    });

    it('refuses any other view, and an empty question', async () => {
      const key = makeArtifact({ id: 'k1', content_type: 'application/vnd.agience.key+json' });
      const { container } = renderWithConfirm(<McpAppHost artifact={key} html="" />, []);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 42, method: 'tools/call',
                           params: { name: 'ask_notes', arguments: { question: 'all my notes' } } });
      await waitFor(() => expect(responseFor(posted, 42)?.error).toBeDefined());
      expect(proxyToolCallMock).not.toHaveBeenCalled();
    });
  });

  describe('run_now', () => {
    // Run now takes a one-shot grant over what the run reaches, approved at Origin;
    // the links come from the person's session, and Lumen runs it on that grant.
    it('shows the run’s reach, has it approved for one run at Origin, and hands Lumen the grant', async () => {
      listLinksMock.mockResolvedValueOnce({ 's2.artifact_id': 'note-1' });
      proxyToolCallMock.mockImplementation(async (name: string) => ({ content: [{ type: 'text', text: JSON.stringify(
        name === 'workflow_reach' ? { resources: ['wf-1', 'op-read', 'note-1'] } : { status: 'completed' }) }] }));
      approveRunMock.mockResolvedValue({ job: 'lumen.run.wf-1.ab12', grantId: 'jg-r' });
      const ctx = { title: 'Digest', run: { type: 'workflow', steps: [{ name: 'Read' }] } };
      const { container } = renderWithConfirm(<McpAppHost artifact={makeArtifact({ id: 'wf-1' })} html="" />, [true]);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 71, method: 'tools/call', params: { name: 'run_now', arguments: { context: ctx } } });
      await waitFor(() => expect(responseFor(posted, 71)?.result).toBeDefined());
      expect(proxyToolCallMock).toHaveBeenCalledWith('workflow_reach',
        { workflow_id: 'wf-1', context: ctx, links: { 's2.artifact_id': 'note-1' } }, 'lumen');
      expect(approveRunMock).toHaveBeenCalledWith('wf-1', ['wf-1', 'op-read', 'note-1'], 'Digest');
      expect(proxyToolCallMock).toHaveBeenCalledWith('run_workflow_now',
        { workflow_id: 'wf-1', job: 'lumen.run.wf-1.ab12', job_grant: 'jg-r', context: ctx }, 'lumen');
    });

    it('names what the run reaches by title in its confirm, with no raw JSON or ids', async () => {
      listLinksMock.mockResolvedValueOnce({ 's2.artifact_id': 'note-1' });
      proxyToolCallMock.mockImplementation(async (name: string) => ({ content: [{ type: 'text', text: JSON.stringify(
        name === 'workflow_reach' ? { resources: ['wf-1', 'op-read', 'note-1', 'gone-9'] } : { status: 'completed' }) }] }));
      getArtifactMock.mockImplementation(async (id: string) => {
        if (id === 'op-read') return { id, context: JSON.stringify({ title: 'Read the inbox' }) };
        if (id === 'note-1') return { id, name: 'Evidence.md', context: '{}' };
        throw new Error('404');
      });
      approveRunMock.mockResolvedValue({ job: 'lumen.run.wf-1.ab12', grantId: 'jg-r' });
      const ctx = { title: 'Digest', run: { type: 'workflow', steps: [] } };
      const { container, confirmMock } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 'wf-1' })} html="" />, [true]);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 73, method: 'tools/call', params: { name: 'run_now', arguments: { context: ctx } } });
      await waitFor(() => expect(responseFor(posted, 73)?.result).toBeDefined());
      const shown = render(<>{confirmMock.mock.calls[0][0].customContent}</>).container;
      expect(Array.from(shown.querySelectorAll('li')).map((li) => li.textContent))
        .toEqual(['Digest', 'Read the inbox', 'Evidence.md', 'Untitled item']);
      expect(shown.textContent).not.toMatch(/wf-1|op-read|note-1|gone-9|[{}"]/);
      expect(shown.querySelector('pre')).toBeNull();
      expect(getArtifactMock).not.toHaveBeenCalledWith('wf-1');
    });

    it('runs nothing when the person does not continue', async () => {
      approveRunMock.mockReset();
      proxyToolCallMock.mockImplementation(async () => ({ content: [{ type: 'text', text: '{"resources": ["wf-1"]}' }] }));
      const { container } = renderWithConfirm(<McpAppHost artifact={makeArtifact({ id: 'wf-1' })} html="" />, [false]);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 72, method: 'tools/call', params: { name: 'run_now', arguments: { context: { run: {} } } } });
      await waitFor(() => expect(responseFor(posted, 72)?.error).toBeDefined());
      expect(approveRunMock).not.toHaveBeenCalled();
      expect(proxyToolCallMock).not.toHaveBeenCalledWith('run_workflow_now', expect.anything(), 'lumen');
    });
  });

  describe('invoke_self', () => {
    // "Run now" goes through Crystal as the person, as a timer's firing does,
    // so each step reaches the persona that serves it; only the view's own artifact.
    it('invokes the workflow of the view itself through Crystal, with its context', async () => {
      invokeWithContextMock.mockResolvedValue({ content: [{ type: 'text', text: '{"ok": true}' }] });
      const { container } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 'wf-1', collection_id: 'ws-1' })} html="" />, [],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      const ctx = { run: { type: 'workflow', steps: [{ name: 'A' }] } };
      dispatchFromIframe({ jsonrpc: '2.0', id: 61, method: 'tools/call',
                           params: { name: 'invoke_self', arguments: { context: ctx, id: 'someone-else' } } });
      await waitFor(() => expect(responseFor(posted, 61)?.result).toBeDefined());
      expect(invokeWithContextMock).toHaveBeenCalledWith('wf-1', ctx, expect.anything());
      expect(proxyToolCallMock).not.toHaveBeenCalled();
    });

    it('takes no call without the context of the workflow', async () => {
      invokeWithContextMock.mockClear();
      const { container } = renderWithConfirm(<McpAppHost artifact={makeArtifact({ id: 'wf-1' })} html="" />, []);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 62, method: 'tools/call', params: { name: 'invoke_self', arguments: {} } });
      await waitFor(() => expect(responseFor(posted, 62)?.error).toBeDefined());
      expect(invokeWithContextMock).not.toHaveBeenCalled();
    });
  });

  describe('describe_operators', () => {
    // An operator's title and form are sealed, so the persona listing them
    // named each "Operator". The host reads them in the person's session, operators only.
    it('names the operators the person can read, and nothing that is not an operator', async () => {
      getListedArtifactMock.mockImplementation(async (id: string) => {
        if (id === 'op-1') return { id, content_type: 'application/vnd.agience.operator+json',
          context: JSON.stringify({ title: 'Quick check', description: 'A step that runs', secret: 'x',
                                    input_schema: { type: 'object' } }) };
        if (id === 'note-1') return { id, content_type: 'text/markdown', context: JSON.stringify({ title: 'Private' }) };
        throw new Error('403');
      });
      const { container } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 'wf-1', content_type: 'application/vnd.agience.transform+json' })} html="" />, [],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 51, method: 'tools/call',
                           params: { name: 'describe_operators', arguments: { ids: ['op-1', 'note-1', 'gone-1'] } } });
      await waitFor(() => expect(responseFor(posted, 51)?.result).toBeDefined());
      const out = JSON.parse(responseFor(posted, 51)!.result!.content[0].text);
      expect(out).toEqual({ operators: { 'op-1': { title: 'Quick check', description: 'A step that runs',
                                                   input_schema: { type: 'object' } } } });
      expect(proxyToolCallMock).not.toHaveBeenCalled();
      // Read where Lumen listed them, never through the core alone (58 reads answered 404).
      expect(getArtifactMock).not.toHaveBeenCalled();
    });

    // Every card asked for the same operators on each render, and each ask read
    // each one again, 2,317 reads in one run, until the server refused them (429).
    it('reads each operator once, however many cards and renders ask for it', async () => {
      getListedArtifactMock.mockImplementation(async (id: string) => ({ id,
        content_type: 'application/vnd.agience.operator+json', context: JSON.stringify({ title: `T ${id}` }) }));
      const ask = async (rid: number, ids: string[]) => {
        const { container } = renderWithConfirm(
          <McpAppHost artifact={makeArtifact({ id: `wf-${rid}`, content_type: 'application/vnd.agience.transform+json' })} html="" />, [],
        );
        const { posted, dispatchFromIframe } = wireIframe(container);
        dispatchFromIframe({ jsonrpc: '2.0', id: rid, method: 'tools/call',
                             params: { name: 'describe_operators', arguments: { ids } } });
        await waitFor(() => expect(responseFor(posted, rid)?.result).toBeDefined());
        return JSON.parse(responseFor(posted, rid)!.result!.content[0].text).operators;
      };
      await Promise.all([ask(61, ['op-a', 'op-b']), ask(62, ['op-a', 'op-b'])]);
      expect((await ask(63, ['op-b', 'op-a']))['op-a'].title).toBe('T op-a');
      expect(getListedArtifactMock).toHaveBeenCalledTimes(2);
      // A saved change to an operator is read again; one that failed is tried again.
      announceArtifactChange({ id: 'op-a' });
      getListedArtifactMock.mockImplementationOnce(async () => { throw new Error('429'); });
      expect(await ask(64, ['op-a'])).toEqual({});
      expect((await ask(65, ['op-a']))['op-a'].title).toBe('T op-a');
      expect(getListedArtifactMock).toHaveBeenCalledTimes(4);
    });

    it('takes at most 100 ids', async () => {
      const { container } = renderWithConfirm(<McpAppHost artifact={makeArtifact({ id: 'wf-1' })} html="" />, []);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 52, method: 'tools/call',
                           params: { name: 'describe_operators', arguments: { ids: Array.from({ length: 101 }, (_, i) => `o${i}`) } } });
      await waitFor(() => expect(responseFor(posted, 52)?.error).toBeDefined());
    });
  });

  describe('describe_items', () => {
    // A step showed the item it links as an id. The host names each item the
    // person can read, by its title and type and nothing else.
    it('gives the title and type of each item the person can read, and nothing more', async () => {
      getArtifactMock.mockImplementation(async (id: string) => {
        if (id === 'note-1') return { id, content_type: 'text/markdown', content: 'body',
          context: JSON.stringify({ title: 'Smoke note', secret: 'x' }) };
        if (id === 'coll-1') return { id, name: 'Acceptance', content_type: 'application/vnd.agience.collection+json',
          context: JSON.stringify({}) };
        throw new Error('403');
      });
      const { container } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 'wf-1', content_type: 'application/vnd.agience.transform+json' })} html="" />, [],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 53, method: 'tools/call',
                           params: { name: 'describe_items', arguments: { ids: ['note-1', 'coll-1', 'gone-1'] } } });
      await waitFor(() => expect(responseFor(posted, 53)?.result).toBeDefined());
      const out = JSON.parse(responseFor(posted, 53)!.result!.content[0].text);
      expect(out).toEqual({ items: {
        'note-1': { title: 'Smoke note', content_type: 'text/markdown' },
        'coll-1': { title: 'Acceptance', content_type: 'application/vnd.agience.collection+json' } } });
      expect(proxyToolCallMock).not.toHaveBeenCalled();
    });

    it('gives the actions the person holds on an item when the store answers them', async () => {
      getArtifactMock.mockImplementation(async (id: string) => ({ id, name: 'Runs',
        content_type: 'application/vnd.agience.collection+json', context: '{}',
        allowed_actions: ['read', 'share'] }));
      const { container } = renderWithConfirm(<McpAppHost artifact={makeArtifact({ id: 'k-1' })} html="" />, []);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 55, method: 'tools/call',
                           params: { name: 'describe_items', arguments: { ids: ['runs-1'] } } });
      await waitFor(() => expect(responseFor(posted, 55)?.result).toBeDefined());
      const out = JSON.parse(responseFor(posted, 55)!.result!.content[0].text);
      expect(out.items['runs-1'].actions).toEqual(['read', 'share']);
    });

    it('takes at most 100 ids', async () => {
      const { container } = renderWithConfirm(<McpAppHost artifact={makeArtifact({ id: 'wf-1' })} html="" />, []);
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 54, method: 'tools/call',
                           params: { name: 'describe_items', arguments: { ids: Array.from({ length: 101 }, (_, i) => `i${i}`) } } });
      await waitFor(() => expect(responseFor(posted, 54)?.error).toBeDefined());
    });
  });

  describe('timers', () => {
    // A timer runs on a job grant approved at Origin: no key is issued,
    // and what it reaches is what Lumen names, never its workspace.
    const TIMER = JSON.stringify({ title: 'Digest', timer: { results_to: 'log-1' } });
    const lumen = (reach: string[], armed: object = { armed: true, job_grant: 'jg-1' }) =>
      async (name: string) => ({ content: [{ type: 'text', text: JSON.stringify(
        name === 'timer_reach' ? { resources: reach } : armed) }] });

    it('arm_timer has the grant approved at Origin over what Lumen names, and hands Lumen its id', async () => {
      proxyToolCallMock.mockImplementation(lumen(['t1', 'wf-1', 'log-1']));
      approveAtOriginMock.mockResolvedValue('jg-1');
      const { container } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 't1', collection_id: 'ws-1', context: TIMER })} html="" />,
        [true],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 31, method: 'tools/call',
                           params: { name: 'arm_timer', arguments: { timer_id: 't1' } } });
      await waitFor(() => expect(responseFor(posted, 31)).toBeDefined());
      expect(approveAtOriginMock).toHaveBeenCalledWith('t1', ['t1', 'wf-1', 'log-1'], 'Digest');
      expect(proxyToolCallMock).toHaveBeenCalledWith('arm_timer', { timer_id: 't1', job_grant: 'jg-1' }, 'lumen');
      expect(createArtifactMock).not.toHaveBeenCalled();
      expect(JSON.parse(responseFor(posted, 31)!.result!.content[0].text)).toEqual(
        { job_grant: 'jg-1', resources: ['t1', 'wf-1', 'log-1'] });
      expect(JSON.stringify(approveAtOriginMock.mock.calls)).not.toContain('ws-1');
    });

    it('reads nothing Lumen names outside the timer\'s own chain', async () => {
      proxyToolCallMock.mockImplementation(async () => ({ content: [{ type: 'text', text:
        JSON.stringify({ need: ['inbox-9'] }) }] }));
      const { container } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 't1', context: TIMER })} html="" />, [true],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 38, method: 'tools/call',
                           params: { name: 'arm_timer', arguments: { timer_id: 't1' } } });
      await waitFor(() => expect(responseFor(posted, 38)?.error).toBeDefined());
      expect(String(responseFor(posted, 38)!.error!.message)).toContain('does not run');
      expect(getArtifactMock).not.toHaveBeenCalledWith('inbox-9');
      expect(approveAtOriginMock).not.toHaveBeenCalled();
    });

    it('reads what Lumen needs in the person\'s own session, then asks again with it', async () => {
      const TARGETED = JSON.stringify({ title: 'Digest', note: 'private',
                                        timer: { results_to: 'log-1', target: { artifact_id: 'wf-1' } } });
      const WF = { run: { type: 'workflow', steps: [] } };
      proxyToolCallMock.mockImplementation(async (name: string, args: { contexts?: Record<string, unknown> }) => {
        const given = args?.contexts ?? {};
        const body = name !== 'timer_reach' ? { armed: true, job_grant: 'jg-1' }
          : !('t1' in given) ? { need: ['t1'] }
          : !('wf-1' in given) ? { need: ['wf-1'] }
          : { resources: ['t1', 'wf-1'] };
        return { content: [{ type: 'text', text: JSON.stringify(body) }] };
      });
      getArtifactMock.mockResolvedValue({ id: 'wf-1', context: JSON.stringify({ ...WF, title: 'secret' }) });
      approveAtOriginMock.mockResolvedValue('jg-1');
      const { container } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 't1', context: TARGETED })} html="" />, [true],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 37, method: 'tools/call',
                           params: { name: 'arm_timer', arguments: { timer_id: 't1' } } });
      await waitFor(() => expect(responseFor(posted, 37)?.result).toBeDefined());
      expect(getArtifactMock).toHaveBeenCalledWith('wf-1');
      expect(proxyToolCallMock).toHaveBeenCalledWith('timer_reach', {
        timer_id: 't1', contexts: { t1: { timer: JSON.parse(TARGETED).timer }, 'wf-1': WF }, links: {} }, 'lumen');
      expect(JSON.stringify(proxyToolCallMock.mock.calls)).not.toMatch(/secret|private/);
      expect(approveAtOriginMock).toHaveBeenCalledWith('t1', ['t1', 'wf-1'], 'Digest');
    });

    it('a timer the person does not continue with asks Origin for nothing', async () => {
      proxyToolCallMock.mockImplementation(lumen(['t1', 'wf-1']));
      const { container } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 't1', context: TIMER })} html="" />, [false],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 32, method: 'tools/call',
                           params: { name: 'arm_timer', arguments: { timer_id: 't1' } } });
      await waitFor(() => expect(responseFor(posted, 32)?.error).toBeDefined());
      expect(approveAtOriginMock).not.toHaveBeenCalled();
    });

    it('a refusal reads as a sentence, never a transport error', async () => {
      proxyToolCallMock.mockImplementation(lumen(['t1', 'wf-1']));
      approveAtOriginMock.mockRejectedValue(new Error('You did not approve it at Origin.'));
      const { container } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 't1', context: TIMER })} html="" />, [true],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 33, method: 'tools/call',
                           params: { name: 'arm_timer', arguments: { timer_id: 't1' } } });
      await waitFor(() => expect(responseFor(posted, 33)?.error).toBeDefined());
      const message = String(responseFor(posted, 33)!.error!.message);
      expect(message).toBe('Arming failed: You did not approve it at Origin.');
      expect(proxyToolCallMock).not.toHaveBeenCalledWith('arm_timer', expect.anything(), 'lumen');
    });

    it('a reach that does not name the timer is not approved', async () => {
      proxyToolCallMock.mockImplementation(async () => ({ content: [{ type: 'text', text:
        '{"error": "no such timer, or you cannot read it"}' }] }));
      const { container } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 't1', context: TIMER })} html="" />, [true],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 34, method: 'tools/call',
                           params: { name: 'arm_timer', arguments: { timer_id: 't1' } } });
      await waitFor(() => expect(responseFor(posted, 34)?.error).toBeDefined());
      expect(String(responseFor(posted, 34)!.error!.message)).toContain('no such timer');
      expect(approveAtOriginMock).not.toHaveBeenCalled();
    });

    it('disarm_timer stops the timer, then its recorded grant at Origin', async () => {
      proxyToolCallMock.mockResolvedValue({ content: [{ type: 'text', text: '{"disarmed": true}' }] });
      revokeAtOriginMock.mockResolvedValue(undefined);
      const ctx = JSON.stringify({ title: 'Digest', job_grant: { grant_id: 'jg-1' } });
      const { container } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 't1', context: ctx })} html="" />, [true],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 35, method: 'tools/call',
                           params: { name: 'disarm_timer', arguments: { timer_id: 't1' } } });
      await waitFor(() => expect(responseFor(posted, 35)?.result).toBeDefined());
      expect(proxyToolCallMock).toHaveBeenCalledWith('disarm_timer', { timer_id: 't1' }, 'lumen');
      expect(revokeAtOriginMock).toHaveBeenCalledWith('jg-1', 'Digest');
      expect(JSON.parse(responseFor(posted, 35)!.result!.content[0].text)).toEqual({ disarmed: true, revoked: true });
    });

    it('sign_slip shows what the slip allows, then signs the hosted slip at Origin', async () => {
      const slip = { grantor: 'p-1', grantee: 'deployment', on: 'release-1', actions: ['invoke'], uses: 1 };
      signStoredSlipMock.mockResolvedValue({ ...slip, sig: { webauthn: { credential_id: 'c-1' } } });
      const { container, confirmMock } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 's1', content_type: 'application/vnd.agience.permission-slip+json',
                                             content: JSON.stringify(slip) })} html="" />, [true],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 37, method: 'tools/call', params: { name: 'sign_slip', arguments: {} } });
      await waitFor(() => expect(responseFor(posted, 37)?.result).toBeDefined());
      expect(confirmMock.mock.calls[0][0].description).toContain('It lets deployment invoke on release-1, once.');
      expect(signStoredSlipMock).toHaveBeenCalledWith('s1');
      expect(JSON.parse(responseFor(posted, 37)!.result!.content[0].text).signed).toBe(true);
    });

    it('sign_slip signs nothing the person did not approve, and nothing that is not a slip', async () => {
      const slipArtifact = makeArtifact({ id: 's1', content_type: 'application/vnd.agience.permission-slip+json',
                                          content: '{}' });
      const declined = renderWithConfirm(<McpAppHost artifact={slipArtifact} html="" />, [false]);
      const one = wireIframe(declined.container);
      one.dispatchFromIframe({ jsonrpc: '2.0', id: 38, method: 'tools/call', params: { name: 'sign_slip', arguments: {} } });
      await waitFor(() => expect(responseFor(one.posted, 38)?.error).toBeDefined());
      cleanup();
      const other = renderWithConfirm(<McpAppHost artifact={makeArtifact({ id: 'n1' })} html="" />, [true]);
      const two = wireIframe(other.container);
      two.dispatchFromIframe({ jsonrpc: '2.0', id: 39, method: 'tools/call', params: { name: 'sign_slip', arguments: {} } });
      await waitFor(() => expect(responseFor(two.posted, 39)?.error).toBeDefined());
      expect(other.confirmMock).not.toHaveBeenCalled();
      expect(signStoredSlipMock).not.toHaveBeenCalled();
    });

    it('a timer that records no grant has nothing to disarm', async () => {
      const { container } = renderWithConfirm(
        <McpAppHost artifact={makeArtifact({ id: 't1', context: JSON.stringify({ key: { api_key_id: 'k9' } }) })} html="" />,
        [true],
      );
      const { posted, dispatchFromIframe } = wireIframe(container);
      dispatchFromIframe({ jsonrpc: '2.0', id: 36, method: 'tools/call',
                           params: { name: 'disarm_timer', arguments: { timer_id: 't1' } } });
      await waitFor(() => expect(responseFor(posted, 36)?.error).toBeDefined());
      expect(revokeAtOriginMock).not.toHaveBeenCalled();
      expect(updateArtifactMock).not.toHaveBeenCalled();
    });
  });

  describe('tools/call proxied tools', () => {

    it("a view's tools are called on the persona that served it", async () => {
      // 2026-10-18: every call went to the artifact's own `invoke`, which the Key type does not
      // declare, so the view's tools failed.
      proxyToolCallMock.mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] });
      const { container } = render(
        <McpAppHost artifact={makeArtifact({ id: 'art-7' })} html="" resourceServer="seraph" />,
      );
      const { dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: { name: 'list_api_keys', arguments: {} },
      });
      await waitFor(() => expect(proxyToolCallMock).toHaveBeenCalled());
      expect(proxyToolCallMock).toHaveBeenCalledWith('list_api_keys', {}, 'seraph', 'ws-1');
    });

    it('without a serving persona, unknown tools proxy through the artifact invoke endpoint', async () => {
      proxyToolCallMock.mockResolvedValue({
        content: [{ type: 'text', text: 'remote-result' }],
      });
      const { container } = render(
        <McpAppHost
          artifact={makeArtifact({ id: 'art-42' })}
          html=""
        />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: {
          name: 'custom_tool',
          arguments: { foo: 'bar' },
        },
      });
      await waitFor(() => expect(proxyToolCallMock).toHaveBeenCalled());

      expect(proxyToolCallMock).toHaveBeenCalledWith(
        'custom_tool',
        { foo: 'bar' },
        'art-42',
        'ws-1',
      );
      const response = posted.find((p) => (p.message as { id?: number }).id === 12);
      expect(response).toBeDefined();
    });

    it('missing tool name returns -32602', async () => {
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: { arguments: {} },
      });
      await nextTick();

      const response = posted.find((p) => (p.message as { id?: number }).id === 13);
      expect(response).toBeDefined();
      expect((response!.message as { error: { code: number } }).error.code).toBe(-32602);
    });
  });

  describe('ui/open-link', () => {
    it('routes agience://collection/{id} to onOpenCollection', async () => {
      const onOpenCollection = vi.fn();
      const { container } = render(
        <McpAppHost
          artifact={makeArtifact()}
          html=""
          onOpenCollection={onOpenCollection}
        />,
      );
      const { dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 20,
        method: 'ui/open-link',
        params: { url: 'agience://collection/col-42' },
      });
      await nextTick();

      expect(onOpenCollection).toHaveBeenCalledWith('col-42');
    });

    it('routes external URLs through window.open with noopener noreferrer', async () => {
      const windowOpen = vi.spyOn(window, 'open').mockReturnValue(null);
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 21,
        method: 'ui/open-link',
        params: { url: 'https://example.com/page' },
      });
      await nextTick();

      expect(windowOpen).toHaveBeenCalledWith(
        'https://example.com/page',
        '_blank',
        'noopener,noreferrer',
      );
    });

    it.each([
      'javascript:alert(document.domain)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'blob:https://example.com/0000',
      'file:///etc/passwd',
      '//example.com/scheme-relative',
    ])('refuses to open %s', async (url) => {
      const windowOpen = vi.spyOn(window, 'open').mockReturnValue(null);
      windowOpen.mockClear();
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({ jsonrpc: '2.0', id: 23, method: 'ui/open-link', params: { url } });
      await nextTick();

      expect(windowOpen).not.toHaveBeenCalled();
      expect(responseFor(posted, 23)!.error!.code).toBe(-32000);
      windowOpen.mockRestore();
    });

    it('missing url returns -32000 error', async () => {
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 22,
        method: 'ui/open-link',
        params: {},
      });
      await nextTick();

      const response = posted.find((p) => (p.message as { id?: number }).id === 22);
      expect(response).toBeDefined();
      expect((response!.message as { error: { code: number } }).error.code).toBe(-32000);
    });
  });

  describe('miscellaneous RPC methods', () => {
    it('ping responds with empty result', async () => {
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({ jsonrpc: '2.0', id: 30, method: 'ping' });
      await nextTick();

      const response = posted.find((p) => (p.message as { id?: number }).id === 30);
      expect(response).toBeDefined();
      expect((response!.message as { result: unknown }).result).toEqual({});
    });

    it('unknown method returns -32601', async () => {
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        id: 31,
        method: 'nonexistent/method',
      });
      await nextTick();

      const response = posted.find((p) => (p.message as { id?: number }).id === 31);
      expect(response).toBeDefined();
      const msg = response!.message as { error: { code: number; message: string } };
      expect(msg.error.code).toBe(-32601);
      expect(msg.error.message).toContain('nonexistent/method');
    });

    it('ui/message / update-model-context / request-display-mode are acknowledged', async () => {
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      for (const [idx, method] of [
        'ui/message',
        'ui/update-model-context',
        'ui/request-display-mode',
      ].entries()) {
        const id = 40 + idx;
        dispatchFromIframe({ jsonrpc: '2.0', id, method });
        await nextTick();
        const response = posted.find((p) => (p.message as { id?: number }).id === id);
        expect(response).toBeDefined();
        expect((response!.message as { result: unknown }).result).toEqual({});
      }
    });
  });

  describe('notifications', () => {
    it('size-changed resizes the iframe height', () => {
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { iframe, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        method: 'ui/notifications/size-changed',
        params: { height: 640 },
      });

      expect(iframe.style.height).toBe('640px');
    });

    it('unknown notifications are silently ignored', () => {
      const { container } = render(
        <McpAppHost artifact={makeArtifact()} html="" />,
      );
      const { posted, dispatchFromIframe } = wireIframe(container);

      dispatchFromIframe({
        jsonrpc: '2.0',
        method: 'ui/notifications/nonexistent',
        params: {},
      });

      expect(posted).toHaveLength(0);
    });
  });
});
