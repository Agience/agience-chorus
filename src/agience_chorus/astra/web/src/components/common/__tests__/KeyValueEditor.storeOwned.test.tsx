import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import KeyValueEditor, { type JSONObject } from '../KeyValueEditor';
import { setRuntimeContentTypes } from '@/registry/content-types';

vi.mock('../../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ activeWorkspace: null }),
}));

/** The root type as the platform's type feed serves it: the context fields every artifact has. */
const ROOT_TYPE = {
  content_type: '*/*',
  definition: {
    context_schema: {
      title: { type: 'string', label: 'Title', editor: 'title' },
      description: { type: 'string', label: 'Description', editor: 'textarea', initial: '' },
      content_type: { type: 'string', label: 'Content Type', editor: 'text', initial: 'text/plain' },
      tags: { type: 'array', label: 'Tags', editor: 'tags', initial: [] },
    },
  },
};

// The editor reads the root type from the registry, which the platform's feed fills at runtime.
beforeEach(() => setRuntimeContentTypes([ROOT_TYPE]));

/** As `GET /artifacts/store-keys` answers. */
const STORE_OWNED = [
  'minted_by', 'minted', 'placement', 'addressing', 'screen', 'enriched', 'caller',
  'provenance', 'provenance_history', 'provenance_evidence', 'content_key',
  'content_cas_ref', 'content_sha256', 'upload', 'processing', 'storage',
];

function contextWithEveryStoreOwnedKey(): JSONObject {
  const ctx: JSONObject = { title: 'Note', my_field: 'mine' };
  for (const key of STORE_OWNED) ctx[key] = { owned_by: 'store', key };
  return ctx;
}

// Custom rows render their key in an <input placeholder="key">.
function customRowKeys(): string[] {
  return screen.queryAllByPlaceholderText('key').map((el) => (el as HTMLInputElement).value);
}

describe('KeyValueEditor with the keys Mantle owns', () => {
  it('offers none of them as editable rows, and keeps an ordinary custom key editable', () => {
    render(<KeyValueEditor value={contextWithEveryStoreOwnedKey()} onChange={vi.fn()} storeKeys={STORE_OWNED} />);

    expect(customRowKeys()).toEqual(['my_field']);
  });

  it('shows them in the read-only section', () => {
    render(<KeyValueEditor value={contextWithEveryStoreOwnedKey()} onChange={vi.fn()} storeKeys={STORE_OWNED} />);

    expect(screen.getByText('System Metadata (Read-only)')).toBeInTheDocument();
    for (const key of STORE_OWNED) {
      expect(screen.getByText(key)).toBeInTheDocument();
    }
  });

  it('passes them through unchanged when an ordinary field is edited', () => {
    const onChange = vi.fn();
    const value = contextWithEveryStoreOwnedKey();
    render(<KeyValueEditor value={value} onChange={onChange} storeKeys={STORE_OWNED} />);

    fireEvent.change(screen.getByDisplayValue('mine'), { target: { value: 'edited' } });

    const next = onChange.mock.calls[onChange.mock.calls.length - 1]?.[0] as JSONObject;
    expect(next.my_field).toBe('edited');
    for (const key of STORE_OWNED) expect(next[key]).toEqual(value[key]);
  });

  it('a custom row cannot set a store-owned key', () => {
    const onChange = vi.fn();
    render(<KeyValueEditor value={{ title: 'Note', my_field: 'mine' }} onChange={onChange} storeKeys={STORE_OWNED} />);

    fireEvent.change(screen.getByDisplayValue('my_field'), { target: { value: 'caller' } });

    const next = onChange.mock.calls[onChange.mock.calls.length - 1]?.[0] as JSONObject;
    expect('caller' in next).toBe(false);
  });

  it('offers the fields the root type declares, each starting from its declared value', () => {
    const onChange = vi.fn();
    render(<KeyValueEditor value={{}} onChange={onChange} storeKeys={STORE_OWNED} />);

    for (const label of ['Title', 'Description', 'Content Type', 'Tags']) {
      expect(screen.getByText(`Add ${label}`)).toBeInTheDocument();
    }
    fireEvent.click(screen.getByText('Add Tags'));
    const next = onChange.mock.calls[onChange.mock.calls.length - 1]?.[0] as JSONObject;
    expect(next.tags).toEqual([]);
  });
});
