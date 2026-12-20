/**
 * Connecting a source in one action: what may be connected comes from the types' own
 * `ui.connect`, grouped so one consent covers a provider's kinds; the person's consent comes back
 * with a code that Iris exchanges into sources, and each source gets a timer that reads it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const proxyToolCall = vi.fn();
vi.mock('../mcp', () => ({ proxyToolCall: (...a: unknown[]) => proxyToolCall(...a) }));
vi.mock('../artifacts', () => ({ getArtifact: async (id: string) => ({ id, context: '{}' }) }));
vi.mock('../armTimer', () => ({ armTimer: vi.fn() }));
vi.mock('../../registry/content-types', () => ({
  getConnectableTypes: () => [{
    content_type: 'application/vnd.agience.source+json',
    connect: {
      kinds: [
        { kind: 'gmail', label: 'Gmail', provider: 'google', scopes: ['mail.read'] },
        { kind: 'google_calendar', label: 'Google Calendar', provider: 'google', scopes: ['calendar.read'] },
        { kind: 'github', label: 'GitHub', provider: 'github', scopes: ['notifications'] },
      ],
      providers: { google: { label: 'Google' }, github: { label: 'GitHub' } },
    },
  }],
}));

import { beginConnect, connectableProviders, finishConnect, READ_EVERY_MINUTES } from '../connect';

const said = (answer: object) => ({ content: [{ type: 'text', text: JSON.stringify(answer) }] });

beforeEach(() => {
  proxyToolCall.mockReset();
  sessionStorage.clear();
});

describe('connecting a source', () => {
  it("lists each provider once, with every kind it gives, from the types' own ui.connect", () => {
    const providers = connectableProviders();
    expect(providers.map((p) => [p.provider, p.label, p.kinds.map((k) => k.kind)])).toEqual([
      ['google', 'Google', ['gmail', 'google_calendar']],
      ['github', 'GitHub', ['github']],
    ]);
  });

  it("asks Iris for the provider's consent page with every kind's scopes and a PKCE challenge", async () => {
    proxyToolCall.mockResolvedValueOnce(said({ url: 'https://consent.test/auth?x=1' }));
    const google = connectableProviders()[0];
    const url = await beginConnect('google', google.kinds, 'inbox-1');
    expect(url).toBe('https://consent.test/auth?x=1');
    const [tool, args, server] = proxyToolCall.mock.calls[0];
    expect([tool, server]).toEqual(['connect_begin', 'iris']);
    expect(args.scopes).toEqual(['mail.read', 'calendar.read']);
    expect(args.redirect_uri).toBe(`${window.location.origin}/oauth/callback`);
    expect(args.code_challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sessionStorage.getItem(`connect_${args.state}`)).toContain('"into":"inbox-1"');
  });

  it('refuses an answer that is not an https consent page, keeping nothing', async () => {
    proxyToolCall.mockResolvedValueOnce(said({ url: 'javascript:alert(1)' }));
    await expect(beginConnect('google', connectableProviders()[0].kinds, 'inbox-1')).rejects.toThrow();
    expect(sessionStorage.length).toBe(0);
  });

  it('finishes with the code and the kept verifier, then gives each source a timer that reads it', async () => {
    proxyToolCall.mockResolvedValueOnce(said({ url: 'https://consent.test/auth' }));
    await beginConnect('google', connectableProviders()[0].kinds, 'inbox-1');
    const begun = proxyToolCall.mock.calls[0][1];
    proxyToolCall.mockReset();
    proxyToolCall
      .mockResolvedValueOnce(said({ sources: [{ id: 's-mail', title: 'Gmail' }, { id: 's-cal', title: 'Google Calendar' }] }))
      .mockResolvedValueOnce(said({ timer_id: 't-mail' }))
      .mockResolvedValueOnce(said({ timer_id: 't-cal' }));
    const connected = await finishConnect('the-code', begun.state);
    const [tool, args, server] = proxyToolCall.mock.calls[0];
    expect([tool, server]).toEqual(['connect_finish', 'iris']);
    expect(args.code).toBe('the-code');
    expect(args.label).toBe('google');
    expect(args.into).toBe('inbox-1');
    expect(args.kinds.map((k: { kind: string }) => k.kind)).toEqual(['gmail', 'google_calendar']);
    expect(typeof args.code_verifier).toBe('string');
    expect(proxyToolCall.mock.calls[1]).toEqual(['schedule_action', {
      workspace_id: 'inbox-1', target_artifact_id: 's-mail', every_minutes: READ_EVERY_MINUTES,
      operation: 'read', title: 'Gmail', inbox_to: 'inbox-1',
    }, 'lumen']);
    expect(connected.map((c) => [c.source, c.timer.id])).toEqual([['s-mail', 't-mail'], ['s-cal', 't-cal']]);
    expect(sessionStorage.length).toBe(0);
  });

  it('refuses a consent this tab did not start', async () => {
    await expect(finishConnect('the-code', 'unknown-state')).rejects.toThrow(/Start it again/);
    expect(proxyToolCall).not.toHaveBeenCalled();
  });

  it("says Iris's refusal as it gave it", async () => {
    proxyToolCall.mockResolvedValueOnce(said({ url: 'https://consent.test/auth' }));
    await beginConnect('github', connectableProviders()[1].kinds, 'inbox-1');
    const { state } = proxyToolCall.mock.calls[0][1];
    proxyToolCall.mockResolvedValueOnce(said({ error: 'This platform has no GitHub client' }));
    await expect(finishConnect('c', state)).rejects.toThrow('This platform has no GitHub client');
  });
});
