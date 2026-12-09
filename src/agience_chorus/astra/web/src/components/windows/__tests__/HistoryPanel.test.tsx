import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listVersionsMock = vi.fn();
const getVersionMock = vi.fn();
const restoreVersionMock = vi.fn();
vi.mock('@/api/history', () => ({
  listVersions: (...args: unknown[]) => listVersionsMock(...args),
  getVersion: (...args: unknown[]) => getVersionMock(...args),
  restoreVersion: (...args: unknown[]) => restoreVersionMock(...args),
}));
const patchArtifactLocallyMock = vi.fn();
let editable = true;
vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({ isEditable: () => editable, patchArtifactLocally: patchArtifactLocallyMock }),
}));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
const listGrantsMock = vi.fn();
vi.mock('@/api/collections', () => ({
  listGrants: (...args: unknown[]) => listGrantsMock(...args),
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'me-1' } }),
}));

import { HistoryPanel } from '../HistoryPanel';

const CARD = { id: 'card-1', context: '{}', content: '' } as never;

describe('HistoryPanel — earlier versions', () => {
  const versions = [
    { id: 'card-1', parent_id: 'card-1@b', current: true, title: 'Three', modified_time: '2026-10-27T10:02:00Z', modified_by: 'me-1' },
    { id: 'card-1@b', parent_id: 'card-1@a', current: false, title: 'Two', modified_time: '2026-10-27T10:01:00Z', modified_by: 'me-1' },
    { id: 'card-1@a', parent_id: null, current: false, title: 'One', modified_time: '2026-10-27T10:00:00Z', modified_by: 'me-1' },
  ];

  beforeEach(() => {
    editable = true;
    listGrantsMock.mockResolvedValue([]);
    listVersionsMock.mockReset();
    listVersionsMock.mockResolvedValue({ artifact_id: 'card-1', items: versions, total: 3, has_more: false });
    getVersionMock.mockReset();
    getVersionMock.mockResolvedValue({ id: 'card-1@a', context: JSON.stringify({ title: 'One' }), content: 'first body' });
    restoreVersionMock.mockReset();
    restoreVersionMock.mockResolvedValue({ id: 'card-1', context: JSON.stringify({ title: 'One' }), content: 'first body' });
    patchArtifactLocallyMock.mockReset();
  });

  it('names who made each version by the name the owner gave their grant, on the card or its record', async () => {
    listVersionsMock.mockResolvedValue({ artifact_id: 'card-1', total: 3, has_more: false, items: [
      { ...versions[0], modified_by: 'me-1' },
      { ...versions[1], modified_by: 'doc-7654321' },
      { ...versions[2], modified_by: 'gone-0000000' },
    ] });
    listGrantsMock.mockImplementation(async (id: string) => (id === 'record-1'
      ? [{ grantee_id: 'doc-7654321', name: 'Dr. Patel', state: 'active' },
         { grantee_id: 'gone-0000000', name: 'Locum, ended', state: 'revoked' }]
      : []));
    render(<HistoryPanel artifact={{ ...(CARD as object), container_ids: ['record-1'] } as never} />);
    await waitFor(() => expect(screen.getByText(/Dr\. Patel \(doc-7654\)/)).toBeTruthy());
    expect(screen.getByText(/Someone else \(gone-000\)/)).toBeTruthy();
    expect(screen.getByText(/· You$/)).toBeTruthy();
    expect(listGrantsMock).toHaveBeenCalledWith('card-1');
    expect(listGrantsMock).toHaveBeenCalledWith('record-1');
  });

  it('shows an earlier version and restores it', async () => {
    render(<HistoryPanel artifact={CARD} />);
    await waitFor(() => expect(screen.getByTestId('versions-panel')).toBeTruthy());
    expect(screen.getByText('Current')).toBeTruthy();
    fireEvent.click(screen.getByText('One'));
    await waitFor(() => expect(screen.getByText('first body')).toBeTruthy());
    expect(getVersionMock).toHaveBeenCalledWith('card-1', 'card-1@a');
    fireEvent.click(screen.getByText('Restore this version'));
    await waitFor(() => expect(restoreVersionMock).toHaveBeenCalledWith('card-1', 'card-1@a'));
    await waitFor(() => expect(patchArtifactLocallyMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'card-1', content: 'first body' })));
  });

  it('offers no restore to someone who cannot change the card', async () => {
    editable = false;
    render(<HistoryPanel artifact={CARD} />);
    await waitFor(() => expect(screen.getByTestId('versions-panel')).toBeTruthy());
    fireEvent.click(screen.getByText('One'));
    await waitFor(() => expect(screen.getByText('first body')).toBeTruthy());
    expect(screen.queryByText('Restore this version')).toBeNull();
  });

  it('says which version is chosen, and which is current, to a screen reader', async () => {
    render(<HistoryPanel artifact={CARD} />);
    await waitFor(() => expect(screen.getByTestId('versions-panel')).toBeTruthy());
    const row = (title: string) => screen.getByText(title).closest('button') as HTMLButtonElement;
    expect(row('One').getAttribute('aria-pressed')).toBe('false');
    expect(row('Three').getAttribute('aria-current')).toBe('true');
    fireEvent.click(row('One'));
    expect(row('One').getAttribute('aria-pressed')).toBe('true');
    expect(row('Two').getAttribute('aria-pressed')).toBe('false');
  });

  it('offers Try again when the versions could not be loaded, and lists them on a second read', async () => {
    listVersionsMock.mockRejectedValueOnce({ response: { status: 500 } });
    render(<HistoryPanel artifact={CARD} />);
    await waitFor(() => expect(screen.getByText('The versions could not be loaded.')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByTestId('versions-panel')).toBeTruthy());
    expect(listVersionsMock).toHaveBeenCalledTimes(2);
  });

  it('offers Try again when one version could not be loaded', async () => {
    getVersionMock.mockRejectedValueOnce(new Error('500'));
    render(<HistoryPanel artifact={CARD} />);
    await waitFor(() => expect(screen.getByTestId('versions-panel')).toBeTruthy());
    fireEvent.click(screen.getByText('One'));
    await waitFor(() => expect(screen.getByText('This version could not be loaded.')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByText('first body')).toBeTruthy());
  });

  it('says there are no earlier versions yet', async () => {
    listVersionsMock.mockResolvedValue({ artifact_id: 'card-1', items: [versions[0]], total: 1, has_more: false });
    render(<HistoryPanel artifact={CARD} />);
    await waitFor(() => expect(screen.getByText(/No earlier versions yet/)).toBeTruthy());
  });
});
