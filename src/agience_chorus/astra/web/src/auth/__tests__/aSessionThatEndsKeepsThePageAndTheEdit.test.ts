import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The token exchange for Mantle is not what this test reads: the person's token goes as it is.
vi.mock('../mantleToken', () => ({ mantleTokenFor: async (token: string) => token }));

import api from '../../api/api';
import { postLoginRedirectTarget } from '../postLoginRedirect';
import { reasonSaid, replayUnsavedWrite, takeSessionEndNote } from '../sessionEnd';

// A session that ends with an artifact open and an edit on its way: the app keeps the page (the open
// artifact is in its path) and the refused write, sends the person to sign in with the reason, and
// after the sign-in sends the write again and lands them back on the artifact.
describe('a session that ends keeps the page and the edit', () => {
  const adapter = api.defaults.adapter;
  const realLocation = window.location;
  let href = '';

  beforeEach(() => {
    href = '';
    // The person's Origin session has ended too, so the token is not renewed (auth/personToken).
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })));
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
    vi.unstubAllGlobals();
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    localStorage.clear();
    sessionStorage.clear();
  });

  async function editRefused() {
    api.defaults.adapter = async (config) => {
      throw Object.assign(new Error('401'), {
        config, response: { status: 401, data: { detail: 'expired' }, headers: {}, config },
      });
    };
    localStorage.setItem('access_token', 'T');
    await api.patch('/artifacts/a1', { context: { title: 'New title' } }).catch(() => undefined);
  }

  it('sends the person to sign in with the reason', async () => {
    await editRefused();
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(href).toBe('/?reason=session_ended');
    expect(reasonSaid('?reason=session_ended')).toMatch(/session ended.*sign in again/i);
  });

  it('sends the edit again with the new sign-in and lands back on the artifact', async () => {
    await editRefused();
    const sent: Array<{ method: string; url: string; data?: unknown }> = [];
    expect(await replayUnsavedWrite(async (w) => { sent.push(w); })).toBe(true);
    expect(sent).toEqual([{ method: 'patch', url: '/artifacts/a1', data: { context: { title: 'New title' } } }]);
    expect(await replayUnsavedWrite(async () => undefined)).toBeNull();  // sent once
    expect(postLoginRedirectTarget()).toBe('/a1');
    expect(postLoginRedirectTarget()).toBe('/');                         // landed once
    expect(takeSessionEndNote()).toBeNull();
  });

  it('names an edit that still cannot be saved, once', async () => {
    await editRefused();
    expect(await replayUnsavedWrite(async () => { throw new Error('refused'); })).toBe(false);
    expect(takeSessionEndNote()).toMatch(/last edit was not saved/i);
    expect(takeSessionEndNote()).toBeNull();
    expect(postLoginRedirectTarget()).toBe('/a1');
  });

  it('keeps no write for a read that was refused', async () => {
    api.defaults.adapter = async (config) => {
      throw Object.assign(new Error('401'), { config, response: { status: 401, data: {}, headers: {}, config } });
    };
    await api.get('/artifacts/a1').catch(() => undefined);
    expect(await replayUnsavedWrite(async () => undefined)).toBeNull();
    expect(postLoginRedirectTarget()).toBe('/a1');
  });

  it('says signed out for a sign-out, and nothing for no reason', () => {
    expect(reasonSaid('?reason=signed_out')).toBe('You signed out.');
    expect(reasonSaid('')).toBeNull();
    expect(reasonSaid('?reason=other')).toBeNull();
  });
});

