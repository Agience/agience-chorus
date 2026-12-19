/** What a person confirms before a workflow runs now: the one confirm every surface shows. */
import type { ConfirmContextValue } from '@/context/dialog/types';
import ReachList from './ReachList';

/** Ask the person to run a workflow over the items `titles` names. */
export function confirmRunNow(dialog: ConfirmContextValue, titles: string[]): Promise<boolean> {
  return dialog.confirm({
    title: 'Run this workflow now?',
    description: 'It runs once, now, as you, reading, writing and running operations in these items '
      + 'and what they contain, and nowhere else. You approve this one run at Origin, in the window '
      + 'that opens next.',
    customContent: <ReachList titles={titles} />,
    confirmLabel: 'Continue at Origin',
    tone: 'warn',
  });
}
