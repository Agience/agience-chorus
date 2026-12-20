import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextType } from 'react';

// The phone's artifact bar: the type's primary action leads it when Mantle lets the person
// invoke the artifact, and runs through the one Run now every surface uses; More lists the actions the
// desktop's menu offers, held to the ones the phone carries out and to what Mantle allows.
const { runWorkflowNow, updateArtifact, operatorsOf, dropOn, TYPE } = vi.hoisted(() => ({
  runWorkflowNow: vi.fn(),
  updateArtifact: vi.fn(),
  operatorsOf: vi.fn(),
  dropOn: vi.fn(),
  TYPE: {
    label: 'Workflow', color: '#8b5cf6', defaultMode: 'floating', defaultState: 'view',
    viewer: async () => ({ default: () => <p>the viewer</p> }),
    primary: { label: 'Run now', op: 'run' },
  } as Record<string, unknown>,
}));
vi.mock('@/registry/content-types', async (orig) => ({
  ...(await orig<typeof import('@/registry/content-types')>()),
  getContentType: () => TYPE,
}));
vi.mock('@/api/runNow', async (orig) => ({ ...(await orig<typeof import('@/api/runNow')>()), runWorkflowNow }));
vi.mock('@/api/artifacts', async (orig) => ({ ...(await orig<typeof import('@/api/artifacts')>()), updateArtifact, keyedCreate, deleteArtifact }));
vi.mock('@/api/drops', () => ({ operatorsOf, dropOn }));
const { keyedCreate, deleteArtifact, coreVisible } = vi.hoisted(() => ({ keyedCreate: vi.fn(), deleteArtifact: vi.fn(), coreVisible: vi.fn() }));
// The reminders are the schedules the person reads, listed by type.
vi.mock('@/api/core', async (orig) => ({ ...(await orig<typeof import('@/api/core')>()), coreVisible }));
vi.mock('@/api/search', () => ({ searchGlobal: vi.fn() }));

import { ConfirmContext } from '@/context/dialog/ConfirmContext';
import type { ConfirmContextValue } from '@/context/dialog/types';
import type { Artifact } from '@/context/workspace/workspace.types';
import ArtifactView from '../ArtifactView';
import { AuthContext } from '@/context/auth/AuthContext';
import { WorkspacesContext } from '@/context/workspaces/WorkspacesContext';

const workflow = (allowed: string[]) => ({
  id: 'wf-1', state: 'live', allowed_actions: allowed, content: '',
  context: JSON.stringify({ title: 'Digest', run: { type: 'workflow', steps: [] } }),
}) as unknown as Artifact;

function open(artifact: Artifact, onBack = () => {}) {
  const dialog = { confirm: async () => true } as unknown as ConfirmContextValue;
  const auth = { user: { id: 'bo' } } as unknown as ContextType<typeof AuthContext>;
  const spaces = { workspaces: [{ id: 'inbox-bo', inbox: true }] } as unknown as ContextType<typeof WorkspacesContext>;
  return render(
    <AuthContext.Provider value={auth}>
      <WorkspacesContext.Provider value={spaces}>
        <ConfirmContext.Provider value={dialog}>
          <ArtifactView artifact={artifact} place="Home" onBack={onBack} />
        </ConfirmContext.Provider>
      </WorkspacesContext.Provider>
    </AuthContext.Provider>,
  );
}

describe('the phone artifact bar', () => {
  beforeEach(() => {
    runWorkflowNow.mockReset().mockResolvedValue({ content: [{ type: 'text', text: '{}' }] });
    updateArtifact.mockReset().mockResolvedValue({});
    operatorsOf.mockReset().mockResolvedValue([]);
    dropOn.mockReset().mockResolvedValue({ accepted: ['wf-1'], refused: [] });
  });

  it('leads with the type\'s Run now, which runs the workflow through the one Run now', async () => {
    open(workflow(['read', 'invoke', 'update', 'share']));
    fireEvent.click(screen.getByRole('button', { name: 'Run now' }));
    await waitFor(() => expect(runWorkflowNow).toHaveBeenCalled());
    const [id, context] = runWorkflowNow.mock.calls[0];
    expect(id).toBe('wf-1');
    expect(context).toMatchObject({ title: 'Digest' });
    expect(await screen.findByRole('status')).toHaveTextContent('Done.');
  });

  it('offers no Run now to a person Mantle does not let invoke it', () => {
    open(workflow(['read']));
    expect(screen.queryByRole('button', { name: 'Run now' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Share' })).toBeTruthy();
  });

  it('lists in More the menu\'s actions the phone carries out, as Mantle allows them', async () => {
    const onBack = vi.fn();
    open(workflow(['read', 'invoke', 'update']), onBack);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const sheet = screen.getByRole('dialog', { name: 'More for Digest' });
    const labels = [...sheet.querySelectorAll('li button span:first-child')].map((s) => s.textContent);
    expect(labels).toEqual(['Assign to collections…', 'Remind me…', 'Copy ID', 'Archive']); // no Share: Mantle does not allow it
    fireEvent.click(screen.getByRole('button', { name: /Archive/ }));
    await waitFor(() => expect(updateArtifact).toHaveBeenCalledWith('wf-1', { state: 'archived' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('lists in More the operators Crystal names for it, and runs one on it as a drop', async () => {
    operatorsOf.mockResolvedValue([{ id: 'op-1', title: 'Summarize', content_type: 'x/y', label: 'Drop to run' }]);
    open(workflow(['read', 'invoke']));
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    await waitFor(() => expect(operatorsOf).toHaveBeenCalledWith('wf-1'));
    fireEvent.click(await screen.findByRole('button', { name: /Summarize/ }));
    await waitFor(() => expect(dropOn).toHaveBeenCalledWith('op-1', ['wf-1']));
    expect(await screen.findByRole('status')).toHaveTextContent('Summarize has it.');
  });

  it('sets a reminder, once or monthly, in the person\'s Inbox on this device\'s clock', async () => {
    keyedCreate.mockResolvedValue({ id: 'rem-1' });
    operatorsOf.mockResolvedValue([]);
    open(workflow(['read']));
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('button', { name: /Remind me/ }));
    fireEvent.change(screen.getByLabelText('When'), { target: { value: '2026-12-03T15:15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set reminder' }));
    await waitFor(() => expect(keyedCreate).toHaveBeenCalledTimes(1));
    const [once] = keyedCreate.mock.calls[0];
    expect(once.container_id).toBe('inbox-bo');
    expect(once.content_type).toBe('application/vnd.agience.schedule+json');
    expect(JSON.parse(once.context)).toMatchObject({ target: 'wf-1', remind: 'bo', at: '2026-12-03T15:15:00',
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    expect(await screen.findByRole('status')).toHaveTextContent('Reminder set');

    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('button', { name: /Remind me/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Monthly' }));
    fireEvent.change(screen.getByLabelText('Day of the month'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '09:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set reminder' }));
    await waitFor(() => expect(keyedCreate).toHaveBeenCalledTimes(2));
    const ctx = JSON.parse(keyedCreate.mock.calls[1][0].context);
    expect(ctx).toMatchObject({ target: 'wf-1', remind: 'bo', cron: '30 9 1 * *' });
    expect(ctx.at).toBeUndefined();
  });

  it('lists the reminders set about the artifact, and cancels one', async () => {
    operatorsOf.mockResolvedValue([]);
    deleteArtifact.mockResolvedValue(undefined);
    coreVisible.mockResolvedValue([
      { id: 'rem-1', context: JSON.stringify({ target: 'wf-1', remind: 'bo', at: '2026-12-03T15:15:00' }) },
      { id: 'rem-2', context: JSON.stringify({ target: 'wf-1', remind: 'bo', cron: '30 9 1 * *' }) },
      { id: 'rem-3', context: JSON.stringify({ target: 'other', remind: 'bo', cron: '0 9 1 * *' }) },
      { id: 'rem-4', context: JSON.stringify({ target: 'wf-1', remind: 'bo', at: '2026-12-01T09:00:00', enabled: false }) },
    ]);
    open(workflow(['read']));
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('button', { name: /Remind me/ }));
    const set = await screen.findByRole('list', { name: 'Reminders set' });
    expect([...set.querySelectorAll('li span')].map((e) => e.textContent)).toEqual(['Once, 2026-12-03 15:15', 'Monthly, day 1 at 09:30']);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel the reminder: Once, 2026-12-03 15:15' }));
    await waitFor(() => expect(deleteArtifact).toHaveBeenCalledWith('rem-1'));
  });
});
