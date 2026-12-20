import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const made = { id: 'new1', content_type: 'text/plain', context: JSON.stringify({ title: 'Pasted text' }),
               content: 'hello', state: 'draft' };
const artifacts = [made];
const upload = vi.fn(async () => ['new1']);
const createArtifact = vi.fn(async () => ({ ...made, id: 'note1', context: JSON.stringify({ title: 'Note 1' }) }));

vi.mock('../../hooks/useContainerView', () => ({ useContainerView: (_c: string, _ch: unknown, held: unknown[]) => ({ view: { artifacts: held }, reload: () => undefined }) }));
vi.mock('../../hooks/useUploadFiles', () => ({ useUploadFiles: () => upload }));
vi.mock('../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ artifacts, createArtifact }) }));
vi.mock('../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: [], activeWorkspace: { id: 'k', name: 'Kitchen' },
                          activeWorkspaceId: 'k', setActiveWorkspaceId: () => undefined }),
}));
vi.mock('../../registry/viewer-map', () => ({ defaultFactory: async () => ({ default: () => <p>viewer</p> }) }));
vi.mock('../../registry/content-types', () => {
  const note = { id: 'note', content_type: 'text/markdown', label: 'Note', color: '#1D4ED8', icon: () => null, everyday: true };
  return { getCreatableTypes: () => [note], getSearchableTypes: () => [note], getContentType: () => note };
});

import PhoneFacet from '../PhoneFacet';

function openCreate() {
  render(<PhoneFacet />);
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
}

// Create on the phone: Paste and File make an artifact in the open workspace through the upload path
// the browser uses, a type makes an empty one, and each opens full screen.
describe('a phone creates from what it holds', () => {
  afterEach(() => { vi.unstubAllGlobals(); upload.mockClear(); });

  it('pastes the clipboard as an artifact and opens it', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { readText: async () => 'hello' } });
    openCreate();
    expect(screen.getByText('Create in Kitchen')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Paste' }));
    await waitFor(() => expect(upload).toHaveBeenCalled());
    const [files, index] = upload.mock.calls[0] as unknown as [File[], number];
    expect(files[0].type).toBe('text/plain');
    expect(files[0].name).toBe('Pasted text.txt');
    expect(files[0].size).toBe(5);
    expect(index).toBe(1);
    expect(await screen.findByRole('dialog', { name: 'Pasted text' })).toBeTruthy();
  });

  it('uploads a picked file and opens it', async () => {
    openCreate();
    const picked = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [picked] } });
    await waitFor(() => expect(upload).toHaveBeenCalledWith([picked], 1));
    expect(await screen.findByRole('dialog', { name: 'Pasted text' })).toBeTruthy();
  });

  it('makes an artifact of a type it may make, and opens it', async () => {
    openCreate();
    fireEvent.click(screen.getByRole('option', { name: 'Note' }));
    await waitFor(() => expect(createArtifact).toHaveBeenCalledWith({ content_type: 'text/markdown', content: '' }));
    expect(await screen.findByRole('dialog', { name: 'Note 1' })).toBeTruthy();
  });

});
