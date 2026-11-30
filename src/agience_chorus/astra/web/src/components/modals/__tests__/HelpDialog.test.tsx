import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import HelpDialog from '../HelpDialog';
import { article, FEEDBACK_HREF, GET_STARTED_STEPS } from '../helpContent';

vi.mock('@/context/shortcuts/useShortcuts', () => ({
  useShortcuts: () => ({ groups: [], openDialog: () => {} }),
}));

describe('HelpDialog', () => {
  it('opens on five getting-started steps, with a feedback link', () => {
    render(<HelpDialog isOpen onClose={() => {}} />);
    expect(GET_STARTED_STEPS.map((s) => s.title)).toEqual([
      'Open a workspace', 'Add an artifact', 'Group artifacts in a collection', 'Build a workflow', 'Share it']);
    for (const s of GET_STARTED_STEPS) expect(screen.getByText(new RegExp(s.title))).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Send feedback' });
    expect(link.getAttribute('href')).toBe(FEEDBACK_HREF);
    expect(FEEDBACK_HREF.startsWith('mailto:connect@agience.ai')).toBe(true);
  });

  it('names Run now plainly and the roles the Share dialog offers', () => {
    const body = (t: string) => GET_STARTED_STEPS.find((s) => s.title === t)?.body ?? '';
    expect(body('Build a workflow')).toContain('then choose Run now. To run it on a schedule, add a timer.');
    expect(body('Share it')).toContain('Viewer, Contributor, Editor, Collaborator or Admin');
  });

  it('says "an artifact", never "a artifact"', () => {
    expect(article('artifact')).toBe('an');
    expect(article('card')).toBe('a');
  });
});
