/**
 * A text artifact whose content URI answers 403 or 404 shows an error, never the error page's body
 * as the artifact's text; a content URL that could not be signed shows an error, not a blank. The
 * media kind comes from the type registry.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

import { ContentRenderer } from '../ContentRenderer';
import { mediaKindOf, setRuntimeContentTypes } from '@/registry/content-types';
import { MEDIA_TYPES } from './mediaTypes';


beforeEach(() => { setRuntimeContentTypes(MEDIA_TYPES); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('ContentRenderer reading content from its URI', () => {
  it('shows an error for a 404, not the body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<h1>Not Found</h1>', { status: 404 })));
    render(<ContentRenderer content="" mime="text/plain" uri="https://files.example.com/a.txt" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded (404)');
    expect(screen.queryByText(/Not Found/)).toBeNull();
  });

  it('shows the text of an ok response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('hello there', { status: 200 })));
    render(<ContentRenderer content="" mime="text/plain" uri="https://files.example.com/a.txt" />);
    await waitFor(() => expect(screen.getByText('hello there')).toBeTruthy());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the error it is given when the content could not be reached', () => {
    render(<ContentRenderer content="" mime="image/png" error="The content could not be loaded." />);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
  });
});

describe('The media kind', () => {
  it('comes from the type the registry resolves', () => {
    expect(mediaKindOf('image/png')).toBe('image');
    expect(mediaKindOf('audio/mpeg')).toBe('audio');
    expect(mediaKindOf('video/mp4')).toBe('video');
    expect(mediaKindOf('application/pdf')).toBe('pdf');
    expect(mediaKindOf('text/plain')).toBeUndefined();
    expect(mediaKindOf(undefined)).toBeUndefined();
  });
});
