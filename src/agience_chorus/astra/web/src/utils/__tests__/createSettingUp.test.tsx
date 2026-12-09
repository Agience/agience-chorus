// A first backlog item in a collection with no Number provider: the person is asked for the
// provider's name and prefix, it is made in the collection and linked under numbered_by, and the
// item is created. No link name or id is typed.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

const addArtifactToWorkspace = vi.fn();
const linkArtifact = vi.fn();
vi.mock('@/api/workspaces', () => ({ addArtifactToWorkspace: (...a: unknown[]) => addArtifactToWorkspace(...a) }));
vi.mock('@/api/artifacts', () => ({ linkArtifact: (...a: unknown[]) => linkArtifact(...a) }));
vi.mock('@/registry/content-types', () => ({
  getContentTypeById: (id: string) => ({
    'application/vnd.agience.backlog-item+json': {
      label: 'Backlog item', setup: { numbered_by: 'application/vnd.agience.number-provider+json' } },
    'application/vnd.agience.number-provider+json': {
      label: 'Number provider',
      contextSchema: { prefix: { type: 'string' }, width: { type: 'integer' } },
      record: { fields: [{ path: 'prefix', label: 'Prefix', editable: true },
                         { path: 'width', label: 'Width', editable: true },
                         { path: 'last', label: 'Last number', editable: false }] } },
    'text/markdown': { label: 'Markdown' },
  } as Record<string, unknown>)[id],
}));

import { createSettingUp, missingEdge } from '../createSettingUp';

const ITEM = { content: '', content_type: 'application/vnd.agience.backlog-item+json' };

function refused(detail: string, status = 409) {
  return Object.assign(new Error(detail), { response: { status, data: { detail } } });
}

/** A dialog that shows its form, lets the test fill it, and answers `answer`. */
function dialogThat(answer: boolean, fill: Record<string, string> = {}) {
  return {
    confirm: vi.fn(async ({ customContent }: { customContent?: ReactNode }) => {
      render(<>{customContent}</>);
      for (const [label, value] of Object.entries(fill)) {
        fireEvent.change(screen.getByLabelText(label), { target: { value } });
      }
      return answer;
    }),
  };
}

describe('createSettingUp', () => {
  beforeEach(() => { addArtifactToWorkspace.mockReset(); linkArtifact.mockReset(); });

  it('reads the missing edge from the store\'s refusal', () => {
    expect(missingEdge(refused('no numbered_by artifact for this collection; nothing was created'))).toBe('numbered_by');
    expect(missingEdge(refused('no numbered_by artifact for this collection', 403))).toBeNull();
  });

  it('sets up a Number provider, links it and creates the item', async () => {
    addArtifactToWorkspace
      .mockRejectedValueOnce(refused('no numbered_by artifact for this collection; nothing was created'))
      .mockResolvedValueOnce({ id: 'np-1' })
      .mockResolvedValueOnce({ id: 'item-1' });
    const dialog = dialogThat(true, { Prefix: 'LEAD', Width: '3' });

    const made = await createSettingUp('col-1', ITEM, dialog, 'Leads');

    expect(made).toEqual({ id: 'item-1' });
    const provider = addArtifactToWorkspace.mock.calls[1];
    expect(provider[0]).toBe('col-1');
    expect(provider[1].content_type).toBe('application/vnd.agience.number-provider+json');
    expect(JSON.parse(provider[1].context)).toMatchObject({ prefix: 'LEAD', width: 3, title: 'Leads number provider' });
    expect(JSON.parse(provider[1].context)).not.toHaveProperty('last');
    expect(linkArtifact).toHaveBeenCalledWith('col-1', 'np-1', 'numbered_by');
    expect(addArtifactToWorkspace.mock.calls[2]).toEqual(['col-1', ITEM]);
  });

  it('makes nothing when the person cancels', async () => {
    addArtifactToWorkspace.mockRejectedValueOnce(refused('no numbered_by artifact for this collection'));
    expect(await createSettingUp('col-1', ITEM, dialogThat(false), 'Leads')).toBeNull();
    expect(addArtifactToWorkspace).toHaveBeenCalledTimes(1);
    expect(linkArtifact).not.toHaveBeenCalled();
  });

  it('passes on a refusal its type names no setup for', async () => {
    const err = refused('no numbered_by artifact for this collection');
    addArtifactToWorkspace.mockRejectedValueOnce(err);
    const dialog = dialogThat(true);
    await expect(createSettingUp('col-1', { content: '', content_type: 'text/markdown' }, dialog)).rejects.toBe(err);
    expect(dialog.confirm).not.toHaveBeenCalled();
  });
});
