import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BulkTagDialog } from '../BulkTagDialog';

function openDialog(onApply = vi.fn(), onClose = vi.fn()) {
  render(<BulkTagDialog open onClose={onClose} onApply={onApply} selectedCount={2} />);
  return { onApply, onClose, box: screen.getByPlaceholderText(/Type a tag/) };
}

describe('the Bulk Tags dialog (B-5754)', () => {
  it('Add Tags takes a tag typed without Enter', async () => {
    const { onApply, onClose, box } = openDialog();
    fireEvent.change(box, { target: { value: 'pilot' } });
    const add = screen.getByRole('button', { name: 'Add Tags' });
    expect(add).not.toBeDisabled();
    fireEvent.click(add);
    await waitFor(() => expect(onApply).toHaveBeenCalledWith({ tags: ['pilot'], replaceExisting: false }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('names each queued tag\'s remove button for the tag', () => {
    const { box } = openDialog();
    fireEvent.change(box, { target: { value: 'pilot' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag pilot' }));
    expect(screen.queryByRole('button', { name: 'Remove tag pilot' })).toBeNull();
  });

  it('stays open when the change was not made', async () => {
    const onApply = vi.fn().mockResolvedValue(false);
    const { onClose } = openDialog(onApply);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Apply Tags' }));
    await waitFor(() => expect(onApply).toHaveBeenCalledWith({ tags: [], replaceExisting: true }));
    expect(onClose).not.toHaveBeenCalled();
  });
});
