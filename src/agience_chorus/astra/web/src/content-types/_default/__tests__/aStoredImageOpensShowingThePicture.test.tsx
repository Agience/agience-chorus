import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const { get, getArtifactContentUrl } = vi.hoisted(() => ({ get: vi.fn(), getArtifactContentUrl: vi.fn() }));
vi.mock('@/api/api', () => ({ get }));
vi.mock('@/api/workspaces', () => ({ getArtifactContentUrl }));
vi.mock('@/hooks/useWorkspaces', () => ({ useWorkspaces: () => ({ activeWorkspaceId: 'w-1' }) }));
vi.mock('@/registry/content-types', () => {
  const image = { id: 'image', content_type: 'image/png', label: 'Image', color: '#5F5B6B', icon: () => null };
  return { getContentType: () => image, mediaKindOf: (t?: string) => (t?.startsWith('image/') ? 'image' : undefined) };
});

import DefaultViewer from '../viewer';

const photo = {
  id: 'a-1', collection_id: 'w-1', content: '',
  context: JSON.stringify({ title: 'Snow pants', content_type: 'image/png', filename: 'IMG_0001.png',
                            content_key: 'k/a-1' }),
};

// A photo a person captures is stored on Mantle, whose content route needs the person's credential,
// which an <img> never sends. The viewer reads the bytes with it and shows them from a blob: URL.
describe('a stored image opens showing the picture', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('reads the bytes with the person credential and shows them, and lets them go on close', async () => {
    getArtifactContentUrl.mockResolvedValue({ url: '/artifacts/a-1/content', expires_in: null });
    get.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    const made = vi.fn(() => 'blob:held-1');
    const freed = vi.fn();
    Object.assign(URL, { createObjectURL: made, revokeObjectURL: freed });
    const { unmount } = render(<DefaultViewer artifact={photo as never} />);
    const img = await screen.findByRole('img');
    expect(img.getAttribute('src')).toBe('blob:held-1');
    expect(get).toHaveBeenCalledWith('/artifacts/a-1/content', { responseType: 'blob' });
    expect(screen.queryByText('(No content)')).toBeNull();
    unmount();
    expect(freed).toHaveBeenCalledWith('blob:held-1');
  });

  it('says so when the bytes cannot be read', async () => {
    getArtifactContentUrl.mockResolvedValue({ url: '/artifacts/a-1/content', expires_in: null });
    get.mockRejectedValue(new Error('403'));
    render(<DefaultViewer artifact={photo as never} />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('The content could not be loaded.'));
  });
});
