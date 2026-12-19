import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ArtifactPath from '../ArtifactPath';

function narrow() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
  }));
}

function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/phone" element={<div>phone facet</div>} />
        <Route path="/:artifactId?" element={<ArtifactPath><div>workspace view</div></ArtifactPath>} />
      </Routes>
    </MemoryRouter>,
  );
}

// On a phone, my.agience.ai's `/` opens the phone Facet; a link to a workspace or artifact still
// opens the workspace view, at any width.
describe('a phone opening / gets the phone Facet', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sends / on a narrow screen to /phone', () => {
    narrow();
    at('/');
    expect(screen.getByText('phone facet')).toBeTruthy();
  });

  it('opens a link to an artifact on a narrow screen in the workspace view', () => {
    narrow();
    at('/0b7c2b1e-5d1a-4c2e-9f3a-1a2b3c4d5e6f');
    expect(screen.getByText('workspace view')).toBeTruthy();
  });
});
