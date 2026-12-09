// B-5786: at phone width the search panel is the hidden pane, and / focused a box no one could see. With onShow,
// / shows the panel first and then focuses its box; without it, / focuses the box at once, as before.
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';

import AdvancedSearch from '../AdvancedSearch';

const { shortcuts } = vi.hoisted(() => ({ shortcuts: new Map<string, (e: KeyboardEvent) => void>() }));

vi.mock('../../../api/search', () => ({
  searchGlobal: vi.fn(),
  searchWorkspace: vi.fn(),
  searchCollection: vi.fn(),
}));

vi.mock('@/context/shortcuts/useShortcuts', () => ({
  useShortcuts: () => ({
    registerShortcut: (s: { id: string; handler: (e: KeyboardEvent) => void }) => {
      shortcuts.set(s.id, s.handler);
      return () => shortcuts.delete(s.id);
    },
  }),
}));

function press() {
  const event = new KeyboardEvent('keydown', { key: '/' });
  Object.defineProperty(event, 'target', { value: document.body });
  act(() => shortcuts.get('search:focus-global')?.(event));
}

function PhoneLayout({ onShow }: { onShow: () => void }) {
  const [pane, setPane] = useState<'left' | 'right'>('right');
  return (
    <div hidden={pane !== 'left'} data-testid="search-pane">
      <AdvancedSearch scope="global" scopeId="" placeholder="Find something..." compact
                      onShow={() => { onShow(); setPane('left'); }} />
    </div>
  );
}

describe('/ and a search box the layout hides', () => {
  it('shows the hidden panel, then focuses its box', async () => {
    const onShow = vi.fn();
    render(<PhoneLayout onShow={onShow} />);
    expect(screen.getByTestId('search-pane').hidden).toBe(true);
    press();
    expect(onShow).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('search-pane').hidden).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText('Find something...')));
  });

  it('focuses the box at once where nothing hides it', () => {
    render(<AdvancedSearch scope="global" scopeId="" placeholder="Find something..." compact />);
    press();
    expect(document.activeElement).toBe(screen.getByPlaceholderText('Find something...'));
  });
});
