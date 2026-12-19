import { describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';

// Opening a note and leaving it writes nothing: with the real editor and the real autosave, a note
// whose content arrives after the view opens (fetched by key) is never saved, least of all as ''.
const TABLE = '| Part | Count |\n| --- | --- |\n| Valve | 2 |\n| Pump | 1 |';
const { writeDocument, content } = vi.hoisted(() => ({
  writeDocument: vi.fn(async (..._a: unknown[]) => '{}'),
  content: { text: '', loading: false },
}));
vi.mock('@/hooks/useWorkspaces', () => ({ useWorkspaces: () => ({ activeWorkspaceId: 'ws-1' }) }));
vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({ isEditable: () => true, writeDocument }),
}));
vi.mock('@/hooks/useArtifactContent', () => ({
  useArtifactContent: () => ({ content: content.text, loading: content.loading }),
}));
vi.mock('@/api/authorship', () => ({ exportDocument: vi.fn() }));

import MarkdownCardViewer from './viewer';

const NOTE = { id: 'n-1', content: '', context: JSON.stringify({ title: 'Parts', content_type: 'text/markdown' }), state: 'live' as const };

describe('leaving a note', () => {
  for (const state of ['edit', 'view'] as const) {
    it(`writes nothing when its table arrived after the view opened (${state})`, async () => {
      vi.useFakeTimers();
      writeDocument.mockClear();
      content.text = ''; content.loading = false;
      const view = render(<MarkdownCardViewer artifact={NOTE} state={state} />);
      content.loading = true;
      view.rerender(<MarkdownCardViewer artifact={NOTE} state={state} />);
      await act(async () => { vi.advanceTimersByTime(10); });
      content.text = TABLE; content.loading = false;
      view.rerender(<MarkdownCardViewer artifact={NOTE} state={state} />);
      await act(async () => { vi.advanceTimersByTime(3000); });
      view.unmount();
      await act(async () => { vi.advanceTimersByTime(3000); });
      vi.useRealTimers();
      expect(writeDocument.mock.calls.map((c) => c[1])).toEqual([]);
    });

    it(`writes nothing when its table was there when the view opened (${state})`, async () => {
      vi.useFakeTimers();
      writeDocument.mockClear();
      content.text = TABLE; content.loading = false;
      const view = render(<MarkdownCardViewer artifact={NOTE} state={state} />);
      await act(async () => { vi.advanceTimersByTime(3000); });
      view.unmount();
      await act(async () => { vi.advanceTimersByTime(3000); });
      vi.useRealTimers();
      expect(writeDocument.mock.calls.map((c) => c[1])).toEqual([]);
    });
  }
});
