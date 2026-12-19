import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';

import { handOverSealed, showIssued, takeIssued } from '../issuedToken';
import type { ConfirmOptions } from '@/context/dialog/types';

describe('issuedToken', () => {
  it('strips `issued` from the record and keeps the tokens it carried', () => {
    const { record, issued } = takeIssued({ id: 'k1', issued: { token_hash: 'agk_k1.s', empty: '' } });
    expect(record).toEqual({ id: 'k1' });
    expect(issued).toEqual({ token_hash: 'agk_k1.s' });
  });

  it('a record with no `issued`, or an empty one, carries no token', () => {
    expect(takeIssued({ id: 'k1' }).issued).toBeNull();
    expect(takeIssued({ id: 'k1', issued: {} })).toEqual({ record: { id: 'k1' }, issued: null });
  });

  it('shows each token once in the dialog', async () => {
    const confirm = vi.fn(async (_o: ConfirmOptions) => true);
    await showIssued({ confirm }, { token_hash: 'agk_k1.s' });
    expect(confirm).toHaveBeenCalledTimes(1);
    const shown = render(<>{confirm.mock.calls[0][0].customContent}</>);
    expect(shown.getByTestId('issued-token').textContent).toBe('agk_k1.s');
  });

  it('shows nothing when nothing was issued', async () => {
    const confirm = vi.fn(async (_o: ConfirmOptions) => true);
    await showIssued({ confirm }, null);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('keeps the copies sealed to a persona apart from the tokens it shows', () => {
    const sealed = { k: 'kid', ct: 'x' };
    const got = takeIssued({ id: 'k1', issued: { token_hash: 'agk_k1.s', sealed: { token_hash: { iris: sealed } } } });
    expect(got.issued).toEqual({ token_hash: 'agk_k1.s' });
    expect(got.sealed).toEqual({ iris: sealed });
    expect(got.record).toEqual({ id: 'k1' });
  });

  it('hands a sealed copy to its persona with the code the person enters, bound to the Key', async () => {
    const confirm = vi.fn(async (o: ConfirmOptions) => {
      const shown = render(<>{o.customContent}</>);
      fireEvent.change(shown.getByTestId('link-code'), { target: { value: ' c0de ' } });
      return true;
    });
    const call = vi.fn(async () => ({ content: [{ type: 'text', text: '{"linked":"U1"}' }] }));
    const got = await handOverSealed({ confirm }, { iris: { ct: 'x' } }, { id: 'v2', root_id: 'k1' }, call);
    expect(call).toHaveBeenCalledWith('link_channel', { code: 'c0de', key_id: 'k1', sealed_key: { ct: 'x' } }, 'iris');
    expect(got).toEqual({ iris: '{"linked":"U1"}' });
  });

  it('hands nothing over when the person closes the dialog or there is no sealed copy', async () => {
    const call = vi.fn();
    expect(await handOverSealed({ confirm: vi.fn(async () => false) }, { iris: {} }, { id: 'k1' }, call)).toEqual({});
    expect(await handOverSealed({ confirm: vi.fn(async () => true) }, undefined, { id: 'k1' }, call)).toEqual({});
    expect(call).not.toHaveBeenCalled();
  });
});
