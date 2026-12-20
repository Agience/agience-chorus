import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../registry/viewer-map', () => ({
  defaultFactory: async () => ({ default: ({ artifact }: { artifact: { content: string } }) => <p>viewer: {artifact.content}</p> }),
}));
vi.mock('../../registry/content-types', () => {
  const message = { id: 'message', content_type: 'application/vnd.agience.message+json', label: 'Message', color: '#1D4ED8' };
  return { getContentType: () => message };
});
vi.mock('../ArtifactActions', () => ({ default: () => null }));

import ArtifactView from '../ArtifactView';
import type { Artifact } from '../../context/workspace/workspace.types';

const item = (context: Record<string, unknown>) => ({
  id: 'm1', content_type: 'application/vnd.agience.message+json', content: 'The quote is attached',
  context: JSON.stringify({ title: 'Boiler quote', ...context }),
} as unknown as Artifact);

// An item a channel brought in (an email, an invite, a review request) opens with a way back to where
// it came from, taken from the link in its context.
describe('an artifact from a channel opens with a way back to its source', () => {
  it('offers the link its context carries, in a new tab', async () => {
    render(<ArtifactView artifact={item({ url: 'https://mail.google.com/mail/u/0/#all/t-a' })} place="Inbox" onBack={vi.fn()} />);
    const link = screen.getByRole('link', { name: 'Open where it came from' });
    expect(link.getAttribute('href')).toBe('https://mail.google.com/mail/u/0/#all/t-a');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(await screen.findByText('viewer: The quote is attached')).toBeTruthy();
  });

  it('offers none for an artifact with no link, or one that is not https', () => {
    render(<ArtifactView artifact={item({})} place="Inbox" onBack={vi.fn()} />);
    expect(screen.queryByRole('link', { name: 'Open where it came from' })).toBeNull();
    render(<ArtifactView artifact={item({ url: 'javascript:alert(1)' })} place="Inbox" onBack={vi.fn()} />);
    expect(screen.queryByRole('link', { name: 'Open where it came from' })).toBeNull();
  });
});
