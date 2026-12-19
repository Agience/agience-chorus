import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { Markdown } from 'tiptap-markdown';
import { PlainMarkdownText } from './plainText';

/**
 * The extensions Markdown is edited with: GitHub-style tables included, so a table reads as a
 * table and is written back as one, a `|` in a cell escaped.
 */
export function markdownSchema() {
  return [
    StarterKit.configure({ text: false }),
    PlainMarkdownText,
    TableKit.configure({ table: { resizable: false } }),
    Markdown.configure({
      html: false,
      transformPastedText: true,
      transformCopiedText: true,
    }),
  ];
}
