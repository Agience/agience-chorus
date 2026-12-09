// The timer artifact's view (lumen `vnd.agience.timer+json`), run as the host runs it: beside Arm it
// says what arming runs and how often, from the form as it stands, and once armed, how to stop it.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// @ts-expect-error jsdom ships no declarations; this test uses its JSDOM constructor alone.
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const VIEW = resolve(__dirname, '../../../../../lumen/ui/application/vnd.agience.timer+json/view.html');

type Sent = { jsonrpc: '2.0'; id?: number; method: string; params?: { name?: string } };

function openView(context: Record<string, unknown>, titles: Record<string, string>) {
  const sent: Sent[] = [];
  const html = readFileSync(VIEW, 'utf-8').replace('<script type="module">', '<script>');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    beforeParse(window: Window) {
      window.postMessage = ((msg: Sent) => { sent.push(msg); }) as typeof window.postMessage;
    },
  });
  const win = dom.window as Window & typeof globalThis;
  const deliver = (data: unknown) => win.dispatchEvent(new win.MessageEvent('message', { data }));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const show = async () => {
    deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify({ artifact_id: 't-1', context }) }] } });
    await tick();
    // The view names each pick in the person's session.
    const req = sent.find((m) => m.method === 'tools/call' && m.params?.name === 'describe_items');
    if (req) {
      const items = Object.fromEntries(Object.entries(titles).map(([id, title]) => [id, { title }]));
      deliver({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: JSON.stringify({ items }) }] } });
      await tick();
    }
  };
  const what = () => win.document.getElementById('armWhat')!.textContent;
  return { show, what, doc: win.document, win };
}

const EVERY_15 = { title: 'Acceptance schedule',
  timer: { schedule: { every_minutes: 15 }, target: { artifact_id: 'wf-1', operation: 'invoke' } } };

describe('the timer view', () => {
  it('says what Arm runs and how often, until it is disarmed', async () => {
    const v = openView(EVERY_15, { 'wf-1': 'Acceptance workflow' });
    await v.show();
    expect(v.what()).toBe('Arm runs “Acceptance workflow” every 15 minutes, until you disarm it.');
  });

  it('follows the form as it is changed', async () => {
    const v = openView(EVERY_15, { 'wf-1': 'Acceptance workflow' });
    await v.show();
    const minutes = v.doc.getElementById('scheduleMinutes') as HTMLInputElement;
    minutes.value = '1';
    minutes.dispatchEvent(new v.win.Event('input'));
    expect(v.what()).toBe('Arm runs “Acceptance workflow” every minute, until you disarm it.');
  });

  it('once armed, says what runs and how to stop it', async () => {
    const v = openView({ ...EVERY_15, job_grant: { grant_id: 'g-1' } }, { 'wf-1': 'Acceptance workflow' });
    await v.show();
    expect(v.what()).toBe('Runs “Acceptance workflow” every 15 minutes. Disarm stops it.');
  });

  it('names the collection and the changes that run a change trigger', async () => {
    const v = openView({ title: 'On new notes', timer: {
      on: { container_id: 'c-1', event_names: ['artifact.created', 'artifact.updated'] },
      target: { artifact_id: 'wf-1' } } }, { 'wf-1': 'Summarize', 'c-1': 'Notes' });
    await v.show();
    expect(v.what()).toBe('Arm runs “Summarize” each time an artifact in “Notes” is added or changed, until you disarm it.');
  });

  it('says what is still to choose before arming', async () => {
    const v = openView({ title: 'New timer', timer: {} }, {});
    await v.show();
    expect(v.what()).toBe('Arm runs the workflow or operator you choose every N minutes, once you set N, until you disarm it.');
  });
});
