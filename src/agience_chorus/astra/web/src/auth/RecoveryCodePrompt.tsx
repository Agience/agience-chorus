/** Shows a new recovery code (auth/custody) once, until the person confirms they saved it, and asks
 *  for the saved one when a new passkey opens nothing yet. */
import { useEffect } from 'react';
import { useConfirm } from '@/context/dialog/useConfirm';
import { askForCodeToOpen, askForRecoveryCode } from './custody';
import { RECOVERY_CODE_NOTE, RECOVERY_WORDS } from './recoveryWords';

export default function RecoveryCodePrompt() {
  const dialog = useConfirm();
  useEffect(() => {
    askForRecoveryCode(async (code) => {
      const options = {
        title: 'Save your recovery code',
        description: RECOVERY_CODE_NOTE,
        customContent: <p className="select-all text-center font-mono text-lg tracking-wide">{code}</p>,
        confirmLabel: 'I have saved it',
        cancelLabel: 'Not yet',
        tone: 'warn' as const,
      };
      while (!await dialog.confirm(options)) { /* shown again until the person has saved it */ }
    });
    askForCodeToOpen(async (problem) => {
      let typed = '';
      const open = await dialog.confirm({
        title: RECOVERY_WORDS.title,
        description: problem ? RECOVERY_WORDS[problem] : RECOVERY_WORDS.why,
        customContent: <input aria-label={RECOVERY_WORDS.field} autoComplete="off" spellCheck={false}
          className="w-full rounded border px-2 py-1 font-mono" onChange={(e) => { typed = e.target.value; }} />,
        confirmLabel: RECOVERY_WORDS.open,
        cancelLabel: RECOVERY_WORDS.skip,
      });
      return open ? typed : null;
    });
    return () => { askForRecoveryCode(null); askForCodeToOpen(null); };
  }, [dialog]);
  return null;
}
