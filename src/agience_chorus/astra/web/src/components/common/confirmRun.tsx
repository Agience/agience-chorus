/** What a person confirms before a workflow runs now: the one confirm every surface shows. */
import type { ConfirmContextValue } from '@/context/dialog/types';
import ReachList from './ReachList';

/** Ask the person to arm a timer over the items `titles` names. */
export function confirmArmTimer(dialog: ConfirmContextValue, titles: string[]): Promise<boolean> {
  return dialog.confirm({
    title: 'Arm this timer?',
    description: 'It will run on its schedule as you, reading, writing and running operations in '
      + 'these items and what they contain, and nowhere else, until you disarm it. You approve it '
      + 'at Origin, in the window that opens next.',
    customContent: <ReachList titles={titles} />,
    confirmLabel: 'Continue at Origin',
    tone: 'warn',
  });
}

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

/** What the person is asked when the job would run on the operator's hosted node (§61). */
export const HOSTED_JOB_CONSENT = 'This job runs on this service\'s servers, not on a device of yours. To open '
  + 'what it reaches while you are away, the server will hold a key for this job alone until the job '
  + 'ends. Allow it?';

/** Ask, once, whether the operator's hosted node may hold the job's key for the job's life. */
export function confirmHostedJob(dialog: ConfirmContextValue): Promise<boolean> {
  return dialog.confirm({
    title: 'Let the server hold this job\'s key?',
    description: HOSTED_JOB_CONSENT,
    confirmLabel: 'Allow',
    cancelLabel: 'Don\'t allow',
    tone: 'warn',
  });
}
