import { useEffect } from 'react';
import { toast } from 'sonner';

import { takeSessionEndNote } from './sessionEnd';

/** Names an edit a session refused as it ended, and that the sign-in after it could not save. */
export default function SessionEndNote() {
  useEffect(() => {
    const note = takeSessionEndNote();
    if (note) toast.error(note);
  }, []);
  return null;
}
