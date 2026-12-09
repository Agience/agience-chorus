import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ArtifactPath from '../ArtifactPath';
import NotFound from '../../pages/NotFound';

function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/settings" element={<div>settings</div>} />
        <Route path="/:artifactId?" element={<ArtifactPath><div>workspace view</div></ArtifactPath>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('a path that is no page and no artifact id shows "No page here" with a link home', () => {
  it.each(['/account', '/approvals', '/a/b/c'])('%s', (path) => {
    at(path);
    expect(screen.getByRole('heading', { name: 'No page here' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to your workspaces' }).getAttribute('href')).toBe('/');
    expect(screen.queryByText('workspace view')).toBeNull();
  });

  it('opens the workspace view at / and at an artifact id', () => {
    at('/');
    expect(screen.getByText('workspace view')).toBeTruthy();
  });

  it('opens the workspace view at an artifact id', () => {
    at('/0b7c2b1e-5d1a-4c2e-9f3a-1a2b3c4d5e6f');
    expect(screen.getByText('workspace view')).toBeTruthy();
  });
});
