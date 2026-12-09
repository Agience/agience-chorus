import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

import WorkspaceDetailModal from '../WorkspaceDetailModal';

describe('WorkspaceDetailModal, creating (BUG-001: a new workspace is named first)', () => {
  it('offers the name it is given, and creates with the name typed', () => {
    const onSave = vi.fn();
    render(
      <WorkspaceDetailModal open mode="create" initial={{ name: 'Untitled workspace 2', description: '' }}
        onSave={onSave} onClose={() => {}} />,
    );
    expect(screen.getByRole('heading', { name: 'New workspace' })).toBeDefined();
    const name = screen.getByLabelText('Name') as HTMLInputElement;
    expect(name.value).toBe('Untitled workspace 2');
    fireEvent.change(name, { target: { value: 'Pilot notes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(onSave).toHaveBeenCalledWith('Pilot notes', '');
  });

  it('creates a workspace with a blank name, left for Mantle to number', () => {
    const onSave = vi.fn();
    render(
      <WorkspaceDetailModal open mode="create" initial={{ name: '', description: '' }}
        onSave={onSave} onClose={() => {}} />,
    );
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '   ' } });
    const create = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('WorkspaceDetailModal, saving (Create says it is saving, a refusal is shown in the dialog)', () => {
  function deferred() {
    let resolve!: () => void, reject!: (e: unknown) => void;
    const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  }

  it('reads Creating… and is disabled while the save runs, and saves once for a double click', async () => {
    const save = deferred();
    const onSave = vi.fn(() => save.promise);
    render(<WorkspaceDetailModal open mode="create" initial={{ name: 'Pilot', description: '' }}
      onSave={onSave} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    const busy = screen.getByRole('button', { name: 'Creating…' }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    fireEvent.submit(busy.closest('form')!);
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => { save.resolve(); await save.promise; });
    expect((screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the server's reason in the dialog when the save is refused, keeping what was typed", async () => {
    const onSave = vi.fn(() => Promise.reject({ response: { status: 403, data: { detail: 'You may not make a workspace here' } } }));
    render(<WorkspaceDetailModal open mode="create" initial={{ name: 'Pilot', description: '' }}
      onSave={onSave} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'notes' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Create' })); });
    expect(screen.getByRole('alert').textContent).toBe('You may not make a workspace here');
    expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('notes');
    expect((screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('reads Saving… while an edit saves', () => {
    const onSave = vi.fn(() => new Promise<void>(() => {}));
    render(<WorkspaceDetailModal open mode="edit" initial={{ name: 'Pilot', description: '' }}
      onSave={onSave} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('names the Name and Description boxes by their labels', () => {
    render(<WorkspaceDetailModal open mode="create" initial={{ name: '', description: '' }}
      onSave={() => {}} onClose={() => {}} />);
    expect(screen.getByLabelText('Name').tagName).toBe('INPUT');
    expect(screen.getByLabelText('Description').tagName).toBe('TEXTAREA');
  });
});
