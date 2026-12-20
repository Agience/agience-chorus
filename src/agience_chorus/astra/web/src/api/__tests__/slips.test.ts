/**
 * A permission slip is signed at Origin's own `/slip` page, in a window the app opens: the app
 * takes back only the very slip it asked to sign, with a passkey assertion, and saves it on the
 * slip's artifact at the version it read.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../config/runtime', () => ({
  getRuntimeConfig: () => ({ originUri: 'https://origin.test' }),
}));
const saved: unknown[][] = [];
vi.mock('../artifacts', () => ({
  readArtifactVersion: async () => ({ artifact: { content: JSON.stringify(SLIP) }, etag: '"v1"' }),
  updateArtifactAtVersion: async (...args: unknown[]) => { saved.push(args); return { artifact: {}, etag: '"v2"' }; },
  getArtifact: async (id: string) => {
    if (id === 'gone') throw new Error('Request failed with status code 404');
    return { id, name: null, context: JSON.stringify({ title: `Title of ${id}` }) };
  },
}));

import { signSlipAtOrigin, signStoredSlip, slipBody, slipDeclining, slipDigest, slipNames, slipRevoking, slipTerms, whenWords } from '../slips';

const SLIP = { grantor: 'person-1', grantee: 'deployment', on: 'release-1', actions: ['invoke', 'read'],
  until: '2026-12-15T14:00:00+00:00', uses: 1, parent: null };
const WEBAUTHN = { credential_id: 'cred-1', authenticator_data: 'YXV0aA', client_data_json: 'Y2xpZW50',
  signature: 'c2ln' };

let popup: { closed: boolean };
let opened: string[];

beforeEach(() => {
  popup = { closed: false };
  opened = [];
  saved.length = 0;
  vi.spyOn(window, 'open').mockImplementation(((url: string) => {
    opened.push(url);
    return popup as unknown as Window;
  }) as typeof window.open);
});

afterEach(() => vi.restoreAllMocks());

function answer(data: object, origin = 'https://origin.test', source: unknown = popup) {
  window.dispatchEvent(new MessageEvent('message', { data, origin, source: source as Window }));
}

function decoded(url: string) {
  const s = new URL(url).searchParams.get('slip') as string;
  return JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')));
}

describe('api/slips', () => {
  it("opens Origin's slip page with the slip's body and this app's origin", async () => {
    const done = signSlipAtOrigin({ ...SLIP, sig: 'old' });
    const url = new URL(opened[0]);
    expect(url.origin + url.pathname).toBe('https://origin.test/slip');
    expect(url.searchParams.get('back')).toBe(window.location.origin);
    expect(decoded(opened[0])).toEqual(SLIP);
    answer({ type: 'agience.slip-signed', slip: { ...SLIP, sig: { webauthn: WEBAUTHN } } });
    await expect(done).resolves.toEqual({ ...SLIP, sig: { webauthn: WEBAUTHN } });
  });

  it('takes no other slip, no unsigned one and nothing from another origin or window', async () => {
    const done = signSlipAtOrigin(SLIP);
    answer({ type: 'agience.slip-signed', slip: { ...SLIP, actions: ['admin'], sig: { webauthn: WEBAUTHN } } });
    answer({ type: 'agience.slip-signed', slip: { ...SLIP, sig: 'deadbeef' } });
    answer({ type: 'agience.slip-signed', slip: { ...SLIP, sig: { webauthn: WEBAUTHN } } }, 'https://evil.test');
    answer({ type: 'agience.slip-signed', slip: { ...SLIP, sig: { webauthn: WEBAUTHN } } }, 'https://origin.test', window);
    answer({ type: 'agience.slip-signed', slip: { ...SLIP, sig: { webauthn: { ...WEBAUTHN, credential_id: 'cred-2' } } } });
    await expect(done).resolves.toEqual({ ...SLIP, sig: { webauthn: { ...WEBAUTHN, credential_id: 'cred-2' } } });
  });

  it('saves the signed slip on its artifact at the version read', async () => {
    const done = signStoredSlip('slip-art-1');
    await new Promise((r) => setTimeout(r, 0));
    answer({ type: 'agience.slip-signed', slip: { ...SLIP, sig: { webauthn: WEBAUTHN } } });
    await done;
    expect(saved).toEqual([['slip-art-1', { content: JSON.stringify({ ...SLIP, sig: { webauthn: WEBAUTHN } }) }, '"v1"']]);
  });
});

// Mantle's own answers for SLIP: slip.declining(SLIP) and slip.digest of SLIP signed with WEBAUTHN.
const DECLINE = { grantor: 'person-1', grantee: 'deployment', on: 'release-1', actions: [],
  until: '2026-12-15T14:00:00+00:00', uses: null, parent: null,
  does: { op: 'sign', args: 'c56283115dcac9a856dab8cccdc3afca5bd7ac492211a801fb8d4f0a1541bbd5' } };
const DIGEST = 'e76bc452d91cabd92d61c749141a1cff6c6cf0f255bf0fa815a6870848fbd6bd';

describe('approve, decline and revoke are slips, as Mantle makes them', () => {
  it("signs a slip's request and start, and leaves out what is not set", () => {
    const does = { op: 'deploy', args: 'ab' };
    expect(slipBody({ ...SLIP, does, from: '2026-12-15T13:00:00+00:00', note: 'x' }))
      .toEqual({ ...SLIP, does, from: '2026-12-15T13:00:00+00:00' });
    expect(Object.keys(slipBody(SLIP))).toEqual(['grantor', 'grantee', 'on', 'actions', 'until', 'uses', 'parent']);
  });

  it('makes the decline and the revoke Mantle makes', async () => {
    expect(await slipDeclining(SLIP)).toEqual(DECLINE);
    const signed = { ...SLIP, sig: { webauthn: WEBAUTHN } };
    expect(await slipDigest(signed)).toBe(DIGEST);
    expect(await slipRevoking(signed)).toEqual({ ...SLIP, actions: [], uses: null, revokes: DIGEST });
  });

  it("takes back the slip's signed decline, the page's Decline", async () => {
    const done = signSlipAtOrigin(SLIP);
    answer({ type: 'agience.slip-signed', slip: { ...DECLINE, sig: { webauthn: WEBAUTHN } } });
    await expect(done).resolves.toEqual({ ...DECLINE, sig: { webauthn: WEBAUTHN } });
  });

  it('takes a decline answered before the decline it is compared with is worked out', async () => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => { release = r; });
    const slow = vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (algorithm, data) => {
      await held;
      return digest(algorithm, data);
    });
    try {
      const done = signSlipAtOrigin(SLIP);
      answer({ type: 'agience.slip-signed', slip: { ...DECLINE, sig: { webauthn: WEBAUTHN } } });
      release();
      await expect(done).resolves.toEqual({ ...DECLINE, sig: { webauthn: WEBAUTHN } });
    } finally {
      slow.mockRestore();
    }
  });
});

describe('slipTerms', () => {
  // Local times, so the words hold in any zone the suite runs in.
  const NOW = new Date(2026, 11, 17, 9, 0);

  it('says what a slip allows in one sentence: the artifact by title, the end in local words, once', () => {
    const until = new Date(2026, 11, 18, 2, 48).toISOString();
    expect(slipTerms(JSON.stringify({ ...SLIP, until }), { 'release-1': 'Release one' }, NOW)).toBe(
      'It lets deployment invoke, read on Release one until tomorrow at 02:48, once.');
    expect(slipTerms(JSON.stringify({ ...SLIP, until, uses: 3 }), {}, NOW)).toBe(
      'It lets deployment invoke, read on release-1 until tomorrow at 02:48, at most 3 times.');
  });

  it('says a time today, tomorrow or on a date, never as a UTC stamp', () => {
    expect(whenWords(new Date(2026, 11, 17, 14, 30).toISOString(), NOW)).toBe('today at 14:30');
    expect(whenWords(new Date(2026, 11, 25, 8, 5).toISOString(), NOW)).toBe('25 Dec 2026 at 08:05');
    expect(whenWords('soon', NOW)).toBe('soon');
  });

  it('finds the titles of what a slip is on, leaving out what it cannot read', async () => {
    expect(await slipNames(JSON.stringify({ ...SLIP, on: ['a1', 'gone'] }))).toEqual({ a1: 'Title of a1' });
    expect(await slipNames('not json')).toEqual({});
  });

  it('says what a decline and a revoke do', () => {
    expect(slipTerms(JSON.stringify(DECLINE))).toBe("It declines deployment's sign on release-1.");
    expect(slipTerms(JSON.stringify({ ...SLIP, actions: [], revokes: DIGEST })))
      .toBe('It ends the slip e76bc452d91c and every slip handed on from it.');
  });

  it('says so when the slip cannot be read', () => {
    expect(slipTerms('not json')).toBe('This slip cannot be read.');
  });
});
