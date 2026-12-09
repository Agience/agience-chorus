// hooks/useCreateRequests.ts
import { useEffect, useRef } from 'react';
import { CREATE_ARTIFACT_EVENT, createRequestOf } from '@/constants/strings';

/** Calls `onCreate` with the content type of each create request sent from anywhere in the app
 *  (`requestCreate`), while the calling component is mounted. */
export function useCreateRequests(onCreate: (contentType: string) => void): void {
  const latest = useRef(onCreate);
  latest.current = onCreate;
  useEffect(() => {
    const take = (e: Event) => {
      const type = createRequestOf(e);
      if (type) latest.current(type);
    };
    window.addEventListener(CREATE_ARTIFACT_EVENT, take);
    return () => window.removeEventListener(CREATE_ARTIFACT_EVENT, take);
  }, []);
}
