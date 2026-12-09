// B-5837: saving the header title showed only a 10 px dot. The save says itself in words, in a status region a
// screen reader reads: Saving…, then Saved for a few seconds, or Not saved.
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';

import FloatingCardWindow from '../FloatingCardWindow';

const store = vi.hoisted(() => ({ title: 'Plans' }));
const save = vi.hoisted(() => ({ isSaving: false, lastSaved: null as Date | null, saveFailed: false }));

vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({
    openedArtifacts: [], keepOpenedArtifact: () => {},
    isEditable: () => true, patchArtifactLocally: vi.fn(),
    artifacts: [{
      id: 'note', root_id: 'note', state: 'live', content: '',
      context: JSON.stringify({ title: store.title, content_type: 'text/markdown' }),
    }],
    displayedArtifacts: [], updateArtifact: vi.fn(), readVersion: async () => ({ etag: '' }),
  }),
}));
vi.mock('@/hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ activeWorkspaceId: 'ws', updateWorkspace: vi.fn(), workspaces: [] }),
}));
vi.mock('@/registry/content-types', () => ({
  getContentType: () => ({ id: 'text', defaultMode: 'floating', defaultState: 'view', states: ['view'],
                           viewer: async () => ({ default: () => <div /> }) }),
}));
vi.mock('@/registry/viewer-map', () => ({ defaultFactory: async () => ({ default: () => <div /> }) }));
vi.mock('@/components/ui/icon-button', () => ({
  IconButton: ({ children, active: _a, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) => (
    <button type="button" {...props}>{children}</button>),
}));
vi.mock('@/components/containers/ContainerCardViewer', () => ({ default: () => <div /> }));
vi.mock('@/hooks/useDebouncedSave', () => ({
  useDebouncedSave: () => ({ ...save, resetTracking: () => {} }),
}));
vi.mock('@/api/collections', () => ({ changeMemberships: vi.fn(),
                                       getCollection: vi.fn().mockResolvedValue({ name: 'x' }) }));

const status = () => screen.getByTestId('title-save-status');
const win = () => <FloatingCardWindow artifactId="note" zIndex={1} onClose={() => {}} />;

describe('the window title says its save', () => {
  it('in a polite status region: Saving…, then Saved for a few seconds', () => {
    vi.useFakeTimers();
    try {
      Object.assign(save, { isSaving: false, lastSaved: null, saveFailed: false });
      const { rerender } = render(win());
      expect(status().getAttribute('role')).toBe('status');
      expect(status().getAttribute('aria-live')).toBe('polite');
      expect(status().textContent).toBe('');
      Object.assign(save, { isSaving: true });
      rerender(win());
      expect(status().textContent).toBe('Saving…');
      Object.assign(save, { isSaving: false, lastSaved: new Date() });
      rerender(win());
      expect(status().textContent).toBe('Saved');
      act(() => { vi.advanceTimersByTime(3100); });
      expect(status().textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says Not saved when the save is refused', () => {
    Object.assign(save, { isSaving: false, lastSaved: null, saveFailed: true });
    render(win());
    expect(status().textContent).toBe('Not saved');
  });
});
