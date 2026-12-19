import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/react';
import { markdownSchema } from './schema';

let editor: Editor | null = null;
afterEach(() => { editor?.destroy(); editor = null; });

function open(md: string): Editor {
  editor = new Editor({ extensions: markdownSchema(), content: md });
  return editor;
}

const markdownOf = (ed: Editor) =>
  (ed.storage as unknown as { markdown: { getMarkdown: () => string } }).markdown.getMarkdown();

const TABLE = [
  '| Finding | Fix |',
  '| --- | --- |',
  '| A failed read | Say so, with Try again |',
  '| Cells a\\|b | **bold** stays |',
].join('\n');

describe('a GitHub-style table in a Markdown artifact', () => {
  it('opens as a table, its rows and cells kept apart', () => {
    const ed = open(`# Review\n\n${TABLE}\n\nAfter.`);
    const html = ed.getHTML();
    expect(html).toContain('<table');
    expect(html.match(/<tr/g)).toHaveLength(3);
    expect(html).toContain('A failed read');
    expect(ed.getText()).not.toContain('A failed readSay so');
  });

  it('is written back as the same table, a | in a cell escaped', () => {
    const md = `# Review\n\n${TABLE}\n\nAfter.`;
    expect(markdownOf(open(md))).toBe(md);
  });
});
