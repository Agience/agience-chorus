import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi } from 'vitest';

const auth = vi.hoisted(() => ({ isAuthenticated: false, loading: false }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));

import LoginProtected from '../LoginProtected';
import { postLoginRedirectTarget, rememberReturnPath } from '../postLoginRedirect';

// A link to an artifact opened signed out (a ticket's link opened from Slack on a phone): the app
// keeps the page, query and fragment included, across the sign-in at Origin, and lands there after
// it, a sign-in that comes back to the app's root as well (B-9255). A path off the app's own
// address is never kept.
describe('a link opened signed out lands on its page after sign-in', () => {
  beforeEach(() => { sessionStorage.clear(); auth.isAuthenticated = false; });

  const Here = () => { const l = useLocation(); return <p data-testid="here">{`${l.pathname}${l.search}${l.hash}`}</p>; };

  it('lands on the kept page when the sign-in comes back to the app\'s root', () => {
    rememberReturnPath('/a1b2c3?view=board#note');
    auth.isAuthenticated = true;
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/:artifactId?" element={<LoginProtected><Here /></LoginProtected>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('here').textContent).toBe('/a1b2c3?view=board#note');
    expect(postLoginRedirectTarget()).toBe('/');
  });

  it('keeps the page a protected route was asked for, and lands there once', () => {
    render(
      <MemoryRouter initialEntries={['/a1b2c3?view=board#note']}>
        <Routes>
          <Route path="/login" element={<p>sign in</p>} />
          <Route path="/:artifactId?" element={<LoginProtected><p>the artifact</p></LoginProtected>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(postLoginRedirectTarget()).toBe('/a1b2c3?view=board#note');
    expect(postLoginRedirectTarget()).toBe('/');
  });

  it.each(['https://elsewhere.example/a1', '//elsewhere.example/a1', '/\\elsewhere.example', 'a1'])(
    'refuses %s, a path off the app', (path) => {
      rememberReturnPath(path);
      expect(postLoginRedirectTarget()).toBe('/');
    });

  it('keeps a waiting service provider\'s sign-in page as before', () => {
    rememberReturnPath('/login?redirect_uri=x&state=y');
    expect(postLoginRedirectTarget()).toBe('/login?redirect_uri=x&state=y');
  });
});
