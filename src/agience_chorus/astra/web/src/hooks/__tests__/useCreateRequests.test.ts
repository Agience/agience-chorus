import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useCreateRequests } from '../useCreateRequests';
import { requestCreate } from '@/constants/strings';

describe('useCreateRequests (B-6015)', () => {
  it('hands each create request to its handler while mounted, and none after', () => {
    const onCreate = vi.fn();
    const { unmount } = renderHook(() => useCreateRequests(onCreate));
    requestCreate('application/vnd.agience.collection+json');
    expect(onCreate).toHaveBeenCalledWith('application/vnd.agience.collection+json');
    unmount();
    requestCreate('application/vnd.agience.workspace+json');
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it('ignores a request that names no type', () => {
    const onCreate = vi.fn();
    renderHook(() => useCreateRequests(onCreate));
    window.dispatchEvent(new CustomEvent('agience:create-artifact', { detail: {} }));
    expect(onCreate).not.toHaveBeenCalled();
  });
});
