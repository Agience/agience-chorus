/** What the person is told about their recovery code (§61: recovery is the person's own). */
export const RECOVERY_CODE_NOTE = 'If you lose your passkey, this code opens your account\'s content, '
  + 'and no one else can recover that content without it. Write it down or print it: it is shown only this once.';

/** What the person is told when asked for the recovery code they saved. */
export const RECOVERY_WORDS = {
  title: 'Enter your recovery code',
  why: 'This passkey does not open your account\'s content yet. Enter the recovery code you saved, '
    + 'and this passkey opens it from now on.',
  unread: 'That is not a recovery code: it is 52 letters and digits, in 13 groups of four.',
  wrong: 'That recovery code does not open your content. Check it and try again, or skip for now.',
  field: 'Recovery code',
  open: 'Open',
  skip: 'Skip',
};
