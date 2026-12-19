import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The token exchange for Mantle is not what this test reads: the person's token goes as it is.
vi.mock('../mantleToken', () => ({ mantleTokenFor: async (token: string) => token }));

import api from '../../api/api';
import { resetPersonTokenForTests } from '../personToken';

// The person's own token lives a few hours and the app holds no refresh token, so it renews
// that token in the person's Origin session (`/auth/me/authority/person-token`): before it expires,
// and once when a call is refused with 401. The person is asked to sign in only when the session
// cannot renew it.
function jwt(sub: string, expInS: number): string {
  const enc = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${enc({ alg: 'RS256' })}.${enc({ sub, exp: Math.floor(Date.now() / 1000) + expInS })}.sig`;
}

describe('a session renews the person\'s token without a sign-in', () => {
  const adapter = api.defaults.adapter;
  const realLocation = window.location;
  let href = '';
  const OLD = jwt('p1', 3600);
  const NEW = jwt('p1', 4 * 3600);

  beforeEach(() => {
    href = '';
    resetPersonTokenForTests();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        pathname: '/a1', search: '', origin: 'http://app.test',
        get href() { return href; }, set href(v: string) { href = v; },
      },
    });
  });

  afterEach(() => {
    api.defaults.adapter = adapter;
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
  });

  function origin(answer: () => Promise<unknown>) {
    const fetchMock = vi.fn(answer);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  const renewed = async () => ({ ok: true, status: 200, json: async () => ({ access_token: NEW, expires_in: 14400 }) });

  /** Mantle refuses any token but NEW with 401; records the bearer of each call. */
  function mantle(seen: string[]) {
    api.defaults.adapter = async (config) => {
      const bearer = String(config.headers?.Authorization ?? '').replace(/^Bearer /, '');
      seen.push(bearer);
      if (bearer !== NEW) {
        throw Object.assign(new Error('401'), { config, response: { status: 401, data: {}, headers: {}, config } });
      }
      return { data: { ok: true }, status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' }, config };
    };
  }

  it('renews a token refused mid-session and sends the call again, with no sign-in', async () => {
    localStorage.setItem('access_token', OLD);
    const fetchMock = origin(renewed);
    const seen: string[] = [];
    mantle(seen);
    const r = await api.get('/artifacts/a1');
    expect(r.data).toEqual({ ok: true });
    expect(seen).toEqual([OLD, NEW]);
    expect(localStorage.getItem('access_token')).toBe(NEW);
    expect(href).toBe('');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/auth\/me\/authority\/person-token$/);
    expect(JSON.parse(String(init.body))).toEqual({ expect_sub: 'p1' });
  });

  it('renews a token about to expire before the call', async () => {
    localStorage.setItem('access_token', jwt('p1', 60));
    origin(renewed);
    const seen: string[] = [];
    mantle(seen);
    await api.get('/artifacts/a1');
    expect(seen).toEqual([NEW]);
  });

  it('renews once for calls refused together, and keeps them all', async () => {
    localStorage.setItem('access_token', OLD);
    const fetchMock = origin(renewed);
    const seen: string[] = [];
    mantle(seen);
    const out = await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);
    expect(out.map((r) => r.data)).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(href).toBe('');
  });

  it('asks the person to sign in when their Origin session has ended', async () => {
    localStorage.setItem('access_token', OLD);
    origin(async () => ({ ok: false, status: 401, json: async () => ({}) }));
    mantle([]);
    await api.get('/artifacts/a1').catch(() => undefined);
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(href).toBe('/?reason=session_ended');
  });
});
