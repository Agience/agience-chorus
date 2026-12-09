import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

import MarkdownCardViewer from './viewer';

const shown = { md: '# Title\n\nBody' };
const hooks: {
  onUpdate?: (a: { editor: unknown }) => void;
  onSave?: (v: string) => Promise<unknown>;
  created?: boolean;
} = {};
const writeDocument = vi.fn(async (..._args: unknown[]) => '{}');
const exportDocument = vi.fn(async (_id: string) => null);

const fakeEditor = {
  commands: {
    setContent: vi.fn(),
    focus: vi.fn(),
  },
  chain: () => ({
    focus: () => ({
      toggleHeading: () => ({ run: vi.fn() }),
      toggleBold: () => ({ run: vi.fn() }),
      toggleItalic: () => ({ run: vi.fn() }),
      toggleStrike: () => ({ run: vi.fn() }),
      toggleCode: () => ({ run: vi.fn() }),
      toggleBulletList: () => ({ run: vi.fn() }),
      toggleOrderedList: () => ({ run: vi.fn() }),
      toggleBlockquote: () => ({ run: vi.fn() }),
      toggleCodeBlock: () => ({ run: vi.fn() }),
      setHorizontalRule: () => ({ run: vi.fn() }),
      undo: () => ({ run: vi.fn() }),
      redo: () => ({ run: vi.fn() }),
    }),
  }),
  isActive: vi.fn(() => false),
  can: () => ({ undo: () => true, redo: () => true }),
  storage: {
    markdown: {
      getMarkdown: () => shown.md,
    },
  },
  setEditable: vi.fn(),
  isFocused: false,
};

vi.mock('@tiptap/react', () => ({
  useEditor: (options?: {
    onCreate?: ({ editor }: { editor: typeof fakeEditor }) => void;
    onUpdate?: (a: { editor: unknown }) => void;
  }) => {
    // TipTap runs onCreate once per editor, not once per render.
    if (!hooks.created) options?.onCreate?.({ editor: fakeEditor });
    hooks.created = true;
    hooks.onUpdate = options?.onUpdate;
    return fakeEditor;
  },
  EditorContent: () => <div data-testid="editor-content">editor-content</div>,
  Node: { create: (spec: object) => spec },
}));

vi.mock('@tiptap/starter-kit', () => ({
  default: { configure: () => ({}) },
}));

vi.mock('@tiptap/extension-placeholder', () => ({
  default: {
    configure: () => ({}),
  },
}));

vi.mock('tiptap-markdown', () => ({
  Markdown: {
    configure: () => ({}),
  },
}));

vi.mock('@/hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ activeWorkspaceId: 'ws-1' }),
}));

vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({
    openedArtifacts: [],
    keepOpenedArtifact: () => {},
    isEditable: (a?: { state?: string } | null) => Boolean(a) && a?.state !== 'archived',
    artifacts: [
      {
        id: 'markdown-1',
        context: JSON.stringify({ title: 'Untitled Markdown', content_type: 'text/markdown' }),
        content: '# Title\n\nBody',
      },
    ],
    updateArtifact: vi.fn(),
    writeDocument,
  }),
}));

vi.mock('@/api/authorship', () => ({
  exportDocument: (id: string) => exportDocument(id),
}));

vi.mock('@/hooks/useDebouncedSave', () => ({
  useDebouncedSave: (_v: string, o: { onSave: (v: string) => Promise<unknown> }) => {
    hooks.onSave = o.onSave;
    return {
    isSaving: false,
    lastSaved: null,
    resetTracking: () => {},
    };
  },
}));

vi.mock('@/components/preview/ContentRenderer', () => ({
  ContentRenderer: ({ content, mime }: { content: string; mime?: string }) => (
    <div data-testid="rendered-markdown">{mime}:{content}</div>
  ),
}));

describe('MarkdownCardViewer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hooks.created = false;
    shown.md = '# Title\n\nBody';
  });

  const md = {
    id: 'markdown-1',
    context: JSON.stringify({ title: 'Untitled Markdown', content_type: 'text/markdown' }),
    content: '# Title\n\nBody',
    state: 'live' as const,
  };

  it('saves with the pasted range, for its authorship record (FR-044)', async () => {
    const version = { etag: '"v1"' };
    render(<MarkdownCardViewer artifact={md} state="edit" version={version} />);
    // A typed line, then a pasted one: only the pasted characters are in the range.
    shown.md = '# Title\n\nBody\n\nmine';
    act(() => hooks.onUpdate?.({ editor: fakeEditor }));
    fireEvent.paste(screen.getByTestId('editor-content'));
    shown.md = '# Title\n\nBody\n\nmine\n\ncopied';
    act(() => hooks.onUpdate?.({ editor: fakeEditor }));
    await act(async () => { await hooks.onSave?.(shown.md); });
    expect(writeDocument).toHaveBeenCalledWith(
      'markdown-1', shown.md, JSON.stringify([[19, 27, { app: 'clipboard' }]]), version,
    );
  });

  it('exports with the authorship summary from the toolbar', async () => {
    render(<MarkdownCardViewer artifact={md} state="edit" />);
    await act(async () => {
      fireEvent.mouseDown(screen.getByTitle('Export with its authorship summary and claim check'));
    });
    expect(exportDocument).toHaveBeenCalledWith('markdown-1');
  });

  it('renders markdown output in view mode', () => {
    render(
      <MarkdownCardViewer
        artifact={{
          id: 'markdown-1',
          context: JSON.stringify({ title: 'Untitled Markdown', content_type: 'text/markdown' }),
          content: '# Title\n\nBody',
          state: 'live' as const,
        }}
        state="view"
      />,
    );

    expect(screen.getByTestId('rendered-markdown')).toHaveTextContent('text/markdown:# Title');
    expect(screen.queryByTestId('editor-content')).not.toBeInTheDocument();
  });

  it('renders the integrated editor in edit mode', () => {
    render(
      <MarkdownCardViewer
        artifact={{
          id: 'markdown-1',
          context: JSON.stringify({ title: 'Untitled Markdown', content_type: 'text/markdown' }),
          content: '# Title\n\nBody',
          state: 'live' as const,
        }}
        state="edit"
      />,
    );

    expect(screen.getByTestId('editor-content')).toBeInTheDocument();
    // The window header holds the artifact's one title; the editor has none of its own.
    expect(screen.queryByPlaceholderText('Title…')).not.toBeInTheDocument();
    expect(screen.queryByTestId('rendered-markdown')).not.toBeInTheDocument();
  });
});