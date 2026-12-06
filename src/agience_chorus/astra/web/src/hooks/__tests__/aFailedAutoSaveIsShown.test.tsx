// A save that fails is said on screen: the hook's toast reaches the one toaster the app mounts
// (sonner's), so a failed auto-save is never silent.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useState, useEffect } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { useDebouncedSave } from '../useDebouncedSave';

function Editor({ onSave }: { onSave: (v: string) => Promise<boolean | void> }) {
  const [value, setValue] = useState('Untitled');
  useDebouncedSave(value, { delay: 10, onSave });
  useEffect(() => { setValue('Renamed'); }, []);
  return null;
}

describe('a failed auto-save', () => {
  it('is shown by the toaster the app mounts', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onSave = vi.fn((_v: string): Promise<boolean | void> => Promise.reject(new Error('refused')));
    render(<><Toaster /><Editor onSave={onSave} /></>);
    expect(await screen.findByText('Failed to auto-save changes.')).toBeTruthy();
    expect(onSave).toHaveBeenCalledWith('Renamed');
    errSpy.mockRestore();
  });
});
