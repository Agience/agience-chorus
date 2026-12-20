// The workflow artifact's view (lumen `vnd.agience.transform+json`), run as the host runs it: its
// steps show once their operators and linked items are read in the person's session,
// and an answer meant for an earlier view of the card never settles a request of this one.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// @ts-expect-error jsdom ships no declarations; this test uses its JSDOM constructor alone.
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const VIEW = resolve(__dirname, '../../../../../lumen/ui/application/vnd.agience.transform+json/view.html');

type Sent = { jsonrpc: '2.0'; id?: number; method: string; params?: { name?: string; arguments?: Record<string, unknown> } };

const OP = 'op-answer';
const NOTE = 'note-1';
const CARD = {
  artifact_id: 'wf-1',
  context: { title: 'Notes', run: { type: 'workflow', steps: [
    { name: 'Answer', operator_id: OP, arguments: { question: 'what?', evidence: '@link.step1.evidence' } }] } },
};
// What Lumen reads: titles are sealed under their owners' keys, so they come back empty.
const CATALOG = {
  operators: [{ id: OP, group: 'mine', title: '', slug: 'answer' }],
  steps: [{ operator_id: OP, operator: '', links: { evidence: { id: NOTE, title: '' } } }],
  inbox_id: '',
};

// `soon`: the view's waits of a second or more pass at once, so a deadline is seen without waiting it.
function openView({ soon = false } = {}) {
  const sent: Sent[] = [];
  const html = readFileSync(VIEW, 'utf-8').replace('<script type="module">', '<script>');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    beforeParse(window: Window) {
      window.postMessage = ((msg: Sent) => { sent.push(msg); }) as typeof window.postMessage;
      if (soon) {
        const later = window.setTimeout.bind(window);
        window.setTimeout = ((fn: () => void, ms?: number) => later(fn, (ms ?? 0) >= 1000 ? 1 : ms)) as typeof window.setTimeout;
      }
    },
  });
  const win = dom.window as Window & typeof globalThis;
  const deliver = (data: unknown) => win.dispatchEvent(new win.MessageEvent('message', { data }));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const answered = new Set<number | undefined>();
  // The view's oldest request by that name not yet answered.
  const answer = (name: string, result: unknown) => {
    const req = sent.find((m) => m.method === 'tools/call' && m.params?.name === name && !answered.has(m.id));
    if (!req) throw new Error(`the view did not ask for ${name}`);
    answered.add(req.id);
    deliver({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: JSON.stringify(result) }] } });
  };
  return { sent, deliver, tick, answer, doc: win.document };
}

const hidden = (doc: Document, id: string) => doc.getElementById(id)!.classList.contains('hidden');

describe('the workflow view', () => {
  it('shows its steps only once their operators and linked items are named', async () => {
    const { deliver, tick, answer, doc } = openView();
    deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify(CARD) }] } });
    await tick();
    // Before the catalog is read: no half-named steps, no "no longer invoke".
    expect(hidden(doc, 'flowCard')).toBe(true);
    expect(hidden(doc, 'reading')).toBe(false);

    answer('workflow_catalog', CATALOG);
    await tick();
    expect(hidden(doc, 'flowCard')).toBe(true);
    answer('describe_operators', { operators: { [OP]: { title: 'Answer from my notes',
      input_schema: { type: 'object', properties: { question: { type: 'string' }, evidence: { type: 'string' } } } } } });
    await tick(); await tick();
    answer('describe_items', { items: { [NOTE]: { title: 'Smoke note' } } });
    await tick(); await tick();

    expect(hidden(doc, 'flowCard')).toBe(false);
    expect(hidden(doc, 'reading')).toBe(true);
    const steps = doc.getElementById('steps')!.textContent!;
    expect(steps).toContain('Answer from my notes');
    expect(steps).toContain('evidence: Smoke note');
    expect(steps).not.toContain('no longer invoke');
    const labels = [...(doc.getElementById('newOp') as HTMLSelectElement).options].map((o) => o.textContent);
    expect(labels).toEqual(['Choose an operator…', 'Answer from my notes']);
  });

  it('shows its steps before the other operators a person may add are read', async () => {
    const { deliver, tick, answer, sent, doc } = openView();
    deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify(CARD) }] } });
    await tick();
    answer('workflow_catalog', { ...CATALOG, operators: [...CATALOG.operators,
      { id: 'op-other', group: 'shared', title: '', slug: 'other' }] });
    await tick();
    const asked = () => sent.filter((m) => m.params?.name === 'describe_operators')
      .map((m) => (m.params!.arguments as { ids: string[] }).ids);
    // The steps' own operator and link are asked for together; the menu waits.
    expect(asked()).toEqual([[OP]]);
    answer('describe_operators', { operators: { [OP]: { title: 'Answer from my notes',
      input_schema: { type: 'object', properties: { question: { type: 'string' } } } } } });
    answer('describe_items', { items: { [NOTE]: { title: 'Smoke note' } } });
    await tick(); await tick();

    expect(hidden(doc, 'flowCard')).toBe(false);
    expect(doc.getElementById('steps')!.textContent).toContain('evidence: Smoke note');
    expect(asked()).toEqual([[OP], ['op-other']]);
    answer('describe_operators', { operators: { 'op-other': { title: 'Another operator' } } });
    await tick(); await tick();
    const labels = [...(doc.getElementById('newOp') as HTMLSelectElement).options].map((o) => o.textContent);
    expect(labels).toContain('Another operator');
  });

  it('offers no operator that is still unnamed once the person has read it', async () => {
    const { deliver, tick, answer, doc } = openView();
    const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
    deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify(CARD) }] } });
    await tick();
    answer('workflow_catalog', { ...CATALOG, operators: [...CATALOG.operators,
      { id: 'op-other', group: 'shared', title: '', slug: '' },
      { id: 'tool-def', group: 'shared', title: '', slug: '' }] });
    await tick();
    answer('describe_operators', { operators: { [OP]: { title: 'Answer from my notes' } } });
    answer('describe_items', { items: { [NOTE]: { title: 'Smoke note' } } });
    await settle();
    answer('describe_operators', { operators: { 'op-other': { title: 'Another operator' },
      'tool-def': { title: '' } } });
    await settle();
    const labels = [...(doc.getElementById('newOp') as HTMLSelectElement).options].map((o) => o.textContent);
    expect(labels).toEqual(['Choose an operator…', 'Answer from my notes', 'Another operator']);
  });

  it('says a step is added once the steps show, while the menu is still being read', async () => {
    const { deliver, tick, answer, sent, doc } = openView();
    const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
    deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify(CARD) }] } });
    await tick();
    const withOther = { ...CATALOG, operators: [...CATALOG.operators,
      { id: 'op-other', group: 'shared', title: '', slug: 'other' }] };
    answer('workflow_catalog', withOther);
    await tick();
    answer('describe_operators', { operators: { [OP]: { title: 'Answer from my notes',
      input_schema: { type: 'object', properties: { question: { type: 'string' } } } } } });
    answer('describe_items', { items: { [NOTE]: { title: 'Smoke note' } } });
    await settle();
    answer('describe_operators', { operators: { 'op-other': { title: 'Another operator' } } });
    await settle();

    (doc.getElementById('newOp') as HTMLSelectElement).value = OP;
    doc.getElementById('newOp')!.dispatchEvent(new doc.defaultView!.Event('change'));
    (doc.getElementById('addStep') as HTMLButtonElement).click();
    await settle();
    expect(doc.getElementById('status')!.textContent).toBe('Adding…');
    answer('update_artifact', {});
    await settle();
    const step = { name: 'Answer', operator_id: OP, arguments: { question: 'what?' } };
    answer('add_workflow_step', { run: { type: 'workflow', steps: [CARD.context.run.steps[0], step] } });
    await settle();
    answer('update_artifact', {});
    await settle();
    answer('workflow_catalog', withOther);
    await settle();
    answer('describe_operators', { operators: { [OP]: { title: 'Answer from my notes' } } });
    answer('describe_items', { items: { [NOTE]: { title: 'Smoke note' } } });
    await settle();

    // The menu's own read is asked for and not yet answered.
    const pending = sent.filter((m) => m.params?.name === 'describe_operators')
      .map((m) => (m.params!.arguments as { ids: string[] }).ids);
    expect(pending).toEqual([[OP], ['op-other'], [OP], ['op-other']]);
    expect(doc.getElementById('status')!.textContent).toBe('Step added.');
  });

  it('shows the steps with the reason when the catalog cannot be read', async () => {
    const { deliver, tick, sent, doc } = openView();
    deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify(CARD) }] } });
    await tick();
    const req = sent.find((m) => m.params?.name === 'workflow_catalog')!;
    deliver({ jsonrpc: '2.0', id: req.id, error: { code: -32000, message: 'Mantle did not answer' } });
    await tick();
    expect(hidden(doc, 'flowCard')).toBe(false);
    expect(doc.getElementById('status')!.textContent).toBe('Mantle did not answer');
    // An unread catalog takes no one's access away: the step keeps its name, and only the reason shows.
    const steps = doc.getElementById('steps')!.textContent!;
    expect(steps).toContain('Answer');
    expect(steps).not.toContain('no longer invoke');
  });

  it("says a step's operator can no longer be invoked once the catalog answers without it", async () => {
    const { deliver, tick, answer, doc } = openView();
    deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify(CARD) }] } });
    await tick();
    answer('workflow_catalog', { operators: [], steps: [{ operator_id: OP, operator: '', links: {} }], inbox_id: '' });
    await tick();
    answer('describe_operators', { operators: {} });
    await tick(); await tick();
    expect(doc.getElementById('steps')!.textContent).toContain('an operator you can no longer invoke');
  });

  it('says the catalog did not answer, instead of reading for ever', async () => {
    const { deliver, doc } = openView({ soon: true });
    deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify(CARD) }] } });
    await new Promise((r) => setTimeout(r, 30));
    expect(hidden(doc, 'reading')).toBe(true);
    expect(doc.getElementById('status')!.textContent).toBe('workflow_catalog did not answer in 30 s.');
    expect(doc.getElementById('steps')!.textContent).not.toContain('no longer invoke');
  });

  it('keeps saying a run waits at Origin when the card comes again and is read', async () => {
    const { deliver, tick, answer, doc } = openView();
    const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
    const card = () => deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify({ ...CARD, context: { ...CARD.context, runs_to: 'runs-1' } }) }] } });
    card();
    await tick();
    answer('workflow_catalog', CATALOG);
    await tick();
    answer('describe_operators', { operators: { [OP]: { title: 'Answer from my notes' } } });
    answer('describe_items', { items: { [NOTE]: { title: 'Smoke note' } } });
    await settle();
    (doc.getElementById('run') as HTMLButtonElement).click();
    await settle();
    answer('update_artifact', {});
    await settle();
    expect(doc.getElementById('status')!.textContent).toBe('Waiting for your approval at Origin…');
    // The save changed the artifact, so the app sends the card again and the view reads it again.
    card();
    await tick();
    answer('workflow_catalog', CATALOG);
    await tick();
    answer('describe_operators', { operators: { [OP]: { title: 'Answer from my notes' } } });
    answer('describe_items', { items: { [NOTE]: { title: 'Smoke note' } } });
    await settle();
    expect(doc.getElementById('status')!.textContent).toBe('Waiting for your approval at Origin…');
  });

  it('takes back what a read said once a later read answers', async () => {
    const { deliver, tick, sent, doc } = openView();
    const answerNew = (name: string, result: unknown) => {
      const req = sent.filter((m) => m.params?.name === name).slice(-1)[0]!;
      deliver({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: JSON.stringify(result) }] } });
    };
    const card = () => deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify(CARD) }] } });
    card();
    await tick();
    const req = sent.find((m) => m.params?.name === 'workflow_catalog')!;
    deliver({ jsonrpc: '2.0', id: req.id, error: { code: -32000, message: 'Mantle did not answer' } });
    await tick();
    expect(doc.getElementById('status')!.textContent).toBe('Mantle did not answer');
    card();
    await tick();
    const again = sent.filter((m) => m.params?.name === 'workflow_catalog').slice(-1)[0]!;
    deliver({ jsonrpc: '2.0', id: again.id, result: { content: [{ type: 'text', text: JSON.stringify(CATALOG) }] } });
    await tick();
    answerNew('describe_operators', { operators: { [OP]: { title: 'Answer from my notes' } } });
    answerNew('describe_items', { items: { [NOTE]: { title: 'Smoke note' } } });
    for (let i = 0; i < 6; i++) await tick();
    expect(doc.getElementById('status')!.textContent).toBe('');
  });

  it('says the app never sent the workflow, instead of reading for ever', async () => {
    const { doc } = openView({ soon: true });
    await new Promise((r) => setTimeout(r, 30));
    expect(hidden(doc, 'reading')).toBe(true);
    expect(doc.getElementById('status')!.textContent).toContain('did not send this workflow');
  });

  it('numbers its requests from its own starting point, so an earlier view\'s answer settles none', async () => {
    const one = openView(), two = openView();
    const first = (v: { sent: Sent[] }) => v.sent.find((m) => m.method === 'ui/initialize')!.id!;
    expect(first(one)).not.toBe(first(two));

    two.deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify(CARD) }] } });
    await two.tick();
    const asked = two.sent.find((m) => m.params?.name === 'workflow_catalog')!.id!;
    // An answer numbered as the earlier view numbered it reaches this one and is dropped.
    const stale = first(one) + (asked - first(two));
    two.deliver({ jsonrpc: '2.0', id: stale, result: { content: [{ type: 'text', text: JSON.stringify({ operators: [], steps: [] }) }] } });
    await two.tick();
    expect(hidden(two.doc, 'flowCard')).toBe(true);
  });
});

describe('the workflow view\'s step buttons', () => {
  const TWO = { artifact_id: 'wf-2', context: { title: 'Two', run: { type: 'workflow', steps: [
    { name: 'First', operator_id: OP, arguments: { question: 'a' } },
    { name: 'Second', operator_id: OP, arguments: { question: 'b' } }] } } };
  const TWO_CATALOG = { operators: [{ id: OP, group: 'mine', title: '', slug: 'answer' }],
    steps: [{ operator_id: OP, operator: '' }, { operator_id: OP, operator: '' }], inbox_id: '' };

  async function loaded() {
    const v = openView();
    const settle = async () => { for (let i = 0; i < 6; i++) await v.tick(); };
    v.deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify(TWO) }] } });
    await v.tick();
    v.answer('workflow_catalog', TWO_CATALOG);
    await v.tick();
    v.answer('describe_operators', { operators: { [OP]: { title: 'Answer from my notes' } } });
    await settle();
    return { ...v, settle };
  }
  const button = (doc: Document, name: string) => doc.querySelector(`button[aria-label="${name}"]`) as HTMLButtonElement;

  it('names each button for its step and disables the ends', async () => {
    const { doc } = await loaded();
    expect(button(doc, 'Move Step 1 up').disabled).toBe(true);
    expect(button(doc, 'Move Step 1 down').disabled).toBe(false);
    expect(button(doc, 'Move Step 2 up').disabled).toBe(false);
    expect(button(doc, 'Move Step 2 down').disabled).toBe(true);
    expect(button(doc, 'Remove Step 2')).toBeTruthy();
    expect(doc.getElementById('status')!.getAttribute('aria-live')).toBe('polite');
    expect(doc.getElementById('every')!.getAttribute('aria-label')).toBeTruthy();
    expect(doc.getElementById('when')!.getAttribute('aria-label')).toBeTruthy();
  });

  it('says a move happened and keeps focus on the moved step', async () => {
    const { doc, answer, settle } = await loaded();
    button(doc, 'Move Step 1 down').focus();
    button(doc, 'Move Step 1 down').click();
    await settle();
    answer('update_artifact', {});
    await settle();
    answer('workflow_catalog', TWO_CATALOG);
    await settle();
    answer('describe_operators', { operators: { [OP]: { title: 'Answer from my notes' } } });
    await settle();
    expect(doc.getElementById('status')!.textContent).toBe('Step moved to 2.');
    expect(doc.getElementById('steps')!.textContent!.indexOf('Second')).toBeLessThan(
      doc.getElementById('steps')!.textContent!.indexOf('First'));
    expect((doc.activeElement as HTMLElement).getAttribute('aria-label')).toMatch(/^Move Step 2 /);
  });
});
