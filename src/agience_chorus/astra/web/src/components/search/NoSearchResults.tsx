/**
 * What a search that found nothing says, on the desktop's search panel and the phone's Search alike:
 * the query, where it looked, and where else to look.
 */
import { EMPTY_STATE } from '@/constants/strings';

export type GlobalSearchSourceScope = 'all' | 'collections' | 'workspaces';

const SCOPE_PLACE: Record<GlobalSearchSourceScope, string> = {
  all: 'your workspaces and collections',
  collections: 'your collections',
  workspaces: 'your workspaces',
};

export default function NoSearchResults({ query, scope = 'all', className = '' }: {
  query: string; scope?: GlobalSearchSourceScope; className?: string;
}) {
  return (
    <div role="status" className={`flex flex-col items-center justify-center px-4 text-center text-sm text-gray-500 gap-2 ${className}`}>
      <p className="font-medium break-words max-w-full">{EMPTY_STATE.NO_SEARCH_RESULTS_FOR(query)}</p>
      <p className="text-xs break-words max-w-full">{EMPTY_STATE.NO_SEARCH_RESULTS_IN(query, SCOPE_PLACE[scope])}</p>
      <p className="text-xs text-gray-400" data-testid="search-no-results-hint">
        {EMPTY_STATE.NO_SEARCH_RESULTS_HINT(scope !== 'all')}
      </p>
    </div>
  );
}
