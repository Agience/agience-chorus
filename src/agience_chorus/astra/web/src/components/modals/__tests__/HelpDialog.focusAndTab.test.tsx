// B-5805: closing the shortcuts panel opened from Help left focus on the page behind both dialogs, and Help reopened
// on the tab it was closed on.
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HelpDialog from '../HelpDialog';
import KeyboardShortcutsDialog from '../KeyboardShortcutsDialog';
import { ShortcutsProvider } from '@/context/shortcuts/ShortcutsProvider';

function Page() {
  const [open, setOpen] = useState(true);
  return (
    <ShortcutsProvider>
      <button type="button" onClick={() => setOpen(true)}>Open help</button>
      <HelpDialog isOpen={open} onClose={() => setOpen(false)} />
      <KeyboardShortcutsDialog />
    </ShortcutsProvider>
  );
}

describe('HelpDialog focus and tab', () => {
  it('gives focus back to Open shortcuts panel when the panel closes', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('tab', { name: 'Shortcuts' }));
    const opener = screen.getByRole('button', { name: 'Open shortcuts panel' });
    await user.click(opener);
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open shortcuts panel' })));
    expect(screen.getByRole('dialog', { name: 'Help' })).toBeTruthy();
  });

  it('opens on Get started again after it was closed on another tab', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('tab', { name: 'Glossary' }));
    expect(screen.getByRole('tab', { name: 'Glossary' }).getAttribute('aria-selected')).toBe('true');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Help' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Open help' }));
    expect(screen.getByRole('tab', { name: 'Get started' }).getAttribute('aria-selected')).toBe('true');
  });
});
