/**
 * The page a provider sends the person back to after they consent to connect a source:
 * the sources are written, and each is turned on with one approval.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { ConfirmContext } from '../../context/dialog/ConfirmContext';

const finishConnect = vi.fn();
const armConnected = vi.fn();
vi.mock('../../api/connect', () => ({
  finishConnect: (...a: unknown[]) => finishConnect(...a),
  armConnected: (...a: unknown[]) => armConnected(...a),
}));

import OAuthCallback from '../OAuthCallback';
import { TimerNotArmed } from '../../api/armTimer';

const confirm = vi.fn(async () => true);
const at = (search: string) => render(
  <ConfirmContext.Provider value={{ confirm }}>
    <MemoryRouter initialEntries={[`/oauth/callback${search}`]}><OAuthCallback /></MemoryRouter>
  </ConfirmContext.Provider>,
);
const gmail = { source: 's-mail', title: 'Gmail', timer: { id: 't-mail' } };

describe('the page a consent comes back to', () => {
  it('lists the sources written and turns one on with its approval', async () => {
    finishConnect.mockResolvedValueOnce([gmail]);
    armConnected.mockImplementationOnce(async (_c: unknown, ok: (t: string[]) => Promise<boolean>) => {
      await ok(['Gmail']);
      return { grantId: 'g1', resources: ['t-mail'] };
    });
    at('?code=the-code&state=s1');
    expect(finishConnect).toHaveBeenCalledWith('the-code', 's1');
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('On')).toBeTruthy();
    expect(confirm).toHaveBeenCalled();
  });

  it('leaves a source off, with nothing said, when the person declines', async () => {
    finishConnect.mockResolvedValueOnce([gmail]);
    armConnected.mockRejectedValueOnce(new TimerNotArmed());
    at('?code=c&state=s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect(await screen.findByRole('button', { name: 'Turn on' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says why a source did not turn on', async () => {
    finishConnect.mockResolvedValueOnce([gmail]);
    armConnected.mockRejectedValueOnce(new Error('Lumen did not arm it'));
    at('?code=c&state=s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Lumen did not arm it');
  });

  it('connects nothing when the person refused consent at the provider', () => {
    finishConnect.mockClear();
    at('?error=access_denied&state=s1');
    expect(screen.getByRole('alert').textContent).toContain('did not give consent');
    expect(finishConnect).not.toHaveBeenCalled();
  });
});
