import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import api from '../api/api';
import { useAuth } from '../hooks/useAuth';
import {
  forgetSignedOut, popReturnPath, replayUnsavedWrite, sessionEndKept, takeSessionEndNote,
} from './sessionEnd';

/**
 * Takes a person back to where their session ended, once they are signed in again: the refused edit
 * is sent once more, the page is opened again (its artifact windows reopen from `popKeptWindows` in
 * the main layout), and a notice says the session ended and whether the edit was saved. The
 * identity provider may sign them in again at once, with no page shown, so this notice is the one
 * place they learn it. On the sign-in page, that page lands them (`postLoginRedirectTarget`).
 */
export default function SessionEndResume() {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const ran = useRef(false);

  useEffect(() => {
    if (!isAuthenticated || ran.current) return;
    ran.current = true;
    forgetSignedOut();
    if (!sessionEndKept()) return;
    const onSignIn = location.pathname === '/login';
    void (async () => {
      const saved = await replayUnsavedWrite((w) => api.request({ method: w.method, url: w.url, data: w.data }));
      if (!onSignIn) {
        const path = popReturnPath();
        if (path && path !== `${location.pathname}${location.search}`) navigate(path, { replace: true });
      }
      const note = takeSessionEndNote();
      if (note) toast.error(`Your session ended. ${note}`);
      else if (saved) toast.success('Your session ended. You are signed in again, and your last edit was saved.');
      else toast('Your session ended. You are signed in again.');
    })();
  }, [isAuthenticated, location.pathname, location.search, navigate]);

  return null;
}
