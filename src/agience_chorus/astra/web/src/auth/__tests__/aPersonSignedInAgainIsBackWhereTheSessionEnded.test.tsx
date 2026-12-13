import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// The token exchange for Mantle is not what this test reads: the person's token goes as it is.
vi.mock('../mantleToken', () => ({ mantleTokenFor: async (token: string) => token }));
const auth = { isAuthenticated: true };
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));
const said: string[] = [];
vi.mock('sonner', () => {
  const toast = Object.assign((m: string) => said.push(m), {
    success: (m: string) => said.push(m), error: (m: string) => said.push(m),
  });
  return { toast };
});

import api from '../../api/api';
import SessionEndResume from '../SessionEndResume';
import {
  popKeptWindows, rememberSignedOut, signInReason, trackOpenWindows,
} from '../sessionEnd';

// The tester's check on prod: an edit answered 401 with an artifact window open. The identity
// provider still held a session and signed the person in again at once, so no sign-in page showed:
// the app came back on the bare workspace, the window gone, the edit lost and nothing said. Here
// the same session end is followed by that silent sign-in, and the person is back on the page with
// its window, the edit is sent again, and a notice says what happened.
describe('a person signed in again is back where the session ended', () => {
  const adapter = api.defaults.adapter;
  const realLocation = window.location;
  let href = '';
  const sent: Array<{ method?: string; url?: string; data?: unknown }> = [];

  beforeEach(() => {
    href = '';
    said.length = 0;
    sent.length = 0;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        pathname: '/w1', search: '', origin: 'http://app.test', hash: '',
        get href() { return href; }, set href(v: string) { href = v; },
      },
    });
  });

  afterEach(() => {
    api.defaults.adapter = adapter;
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    localStorage.clear();
    sessionStorage.clear();
  });

  async function editRefusedWithAWindowOpen() {
    const untrack = trackOpenWindows(() => ['artifact:a1']);
    api.defaults.adapter = async (config) => {
      throw Object.assign(new Error('401'), {
        config, response: { status: 401, data: { detail: 'expired' }, headers: {}, config },
      });
    };
    localStorage.setItem('access_token', 'T');
    await api.patch('/artifacts/a1', { context: { title: 'New title' } }).catch(() => undefined);
    untrack();
  }

  function answering(status: number) {
    api.defaults.adapter = async (config) => {
      sent.push({ method: config.method, url: config.url, data: JSON.parse(String(config.data)) });
      if (status >= 400) {
        throw Object.assign(new Error(String(status)), {
          isAxiosError: true, config, response: { status, data: {}, headers: {}, config },
        });
      }
      return { data: {}, status, statusText: 'OK', headers: { 'content-type': 'application/json' }, config };
    };
  }

  function Where() {
    const loc = useLocation();
    return <span data-testid="at">{loc.pathname}</span>;
  }

  function signedInAgainAt(path: string) {
    localStorage.setItem('access_token', 'T2');
    return render(
      <MemoryRouter initialEntries={[path]}>
        <SessionEndResume />
        <Routes><Route path="*" element={<Where />} /></Routes>
      </MemoryRouter>,
    );
  }

  it('sends the reason to the sign-in page', async () => {
    await editRefusedWithAWindowOpen();
    expect(href).toBe('/?reason=session_ended');
    expect(signInReason('')).toBe('session_ended');  // the bare sign-in page still knows it
  });

  it('lands back on the page, sends the edit again, and says so', async () => {
    await editRefusedWithAWindowOpen();
    answering(200);
    const view = signedInAgainAt('/');
    await waitFor(() => expect(view.getByTestId('at').textContent).toBe('/w1'));
    expect(sent).toEqual([{ method: 'patch', url: '/artifacts/a1', data: { context: { title: 'New title' } } }]);
    await waitFor(() => expect(said).toEqual([expect.stringMatching(/session ended.*edit was saved/i)]));
    expect(popKeptWindows()).toEqual(['artifact:a1']);   // the layout reopens the window
    expect(popKeptWindows()).toEqual([]);
    expect(signInReason('')).toBeNull();
  });

  it('names an edit the new sign-in could not save', async () => {
    await editRefusedWithAWindowOpen();
    answering(409);
    signedInAgainAt('/');
    await waitFor(() => expect(said).toEqual([expect.stringMatching(/session ended.*not saved \(409\)/i)]));
  });

  it('says nothing and goes nowhere when no session ended', async () => {
    answering(200);
    const view = signedInAgainAt('/w2');
    await new Promise((r) => setTimeout(r, 0));
    expect(view.getByTestId('at').textContent).toBe('/w2');
    expect(sent).toEqual([]);
    expect(said).toEqual([]);
  });

  it('keeps a sign-out for the sign-in page, and forgets it once signed in', async () => {
    rememberSignedOut();
    expect(signInReason('')).toBe('signed_out');
    expect(signInReason('?reason=session_ended')).toBe('session_ended');
    signedInAgainAt('/');
    await waitFor(() => expect(signInReason('')).toBeNull());
  });
});
