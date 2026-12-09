// components/browser/EmptyState.tsx
import { useRef } from 'react';
import { Inbox, Plus, FolderPlus, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EMPTY_STATE } from '@/constants/strings';

interface EmptyStateProps {
  type: 'no-artifacts' | 'no-search-results' | 'no-source';
  searchQuery?: string;
  onClearSearch?: () => void;
  /** Shown as "Clear filters" in the no-search-results state when filters hide every card. */
  onClearFilters?: () => void;
  /** Shown as "Create a workspace" in the no-source state only: inside a workspace, the empty
   *  state offers only what fills it. */
  onCreateWorkspace?: () => void;
  /** Shown as "New artifact" in the no-artifacts and no-source states. */
  onCreateCard?: () => void;
  /** Shown as "Upload" in the no-artifacts state: the files chosen go into the open workspace. */
  onUploadFiles?: (files: File[]) => void;
  /** The empty workspace is the user's Inbox. */
  isInbox?: boolean;
}

function CreateActions({ onCreateWorkspace, onCreateCard, onUploadFiles }: Pick<EmptyStateProps, 'onCreateWorkspace' | 'onCreateCard' | 'onUploadFiles'>) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  if (!onCreateWorkspace && !onCreateCard && !onUploadFiles) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
      {onCreateCard && (
        <Button size="sm" onClick={onCreateCard}>
          <Plus />
          {EMPTY_STATE.NEW_CARD}
        </Button>
      )}
      {onUploadFiles && (
        <>
          <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
            <Upload />
            {EMPTY_STATE.UPLOAD}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            data-testid="empty-state-upload"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length) onUploadFiles(files);
            }}
          />
        </>
      )}
      {onCreateWorkspace && (
        <Button size="sm" variant="outline" onClick={onCreateWorkspace}>
          <FolderPlus />
          {EMPTY_STATE.CREATE_WORKSPACE}
        </Button>
      )}
    </div>
  );
}

export default function EmptyState({
  type,
  searchQuery,
  onClearSearch,
  onClearFilters,
  onCreateWorkspace,
  onCreateCard,
  onUploadFiles,
  isInbox = false,
}: EmptyStateProps) {

  if (type === 'no-source') {
    return (
      <div className="flex h-full items-center justify-center px-6 py-12">
        <div className="w-full max-w-2xl rounded-2xl border border-dashed border-slate-300 bg-white px-8 py-12 text-center shadow-sm">
          <Inbox className="mx-auto mb-4 h-16 w-16 text-slate-300" />
          <p className="text-lg font-semibold text-slate-900">{EMPTY_STATE.NO_SOURCE_TITLE}</p>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
            {EMPTY_STATE.NO_SOURCE_BODY}
          </p>
          <CreateActions onCreateWorkspace={onCreateWorkspace} onCreateCard={onCreateCard} />
        </div>
      </div>
    );
  }

  if (type === 'no-search-results') {
    return (
      <div className="flex flex-col items-center justify-center h-full px-4 text-center gap-2 text-gray-500">
        <p className="font-medium">{EMPTY_STATE.NO_SEARCH_RESULTS_TITLE}</p>
        <p className="text-xs">
          {searchQuery ? EMPTY_STATE.NO_SEARCH_RESULTS_BODY(searchQuery) : EMPTY_STATE.NO_FILTER_RESULTS_BODY}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {onClearSearch && (
            <Button size="sm" variant="outline" onClick={onClearSearch}>
              {EMPTY_STATE.CLEAR_SEARCH}
            </Button>
          )}
          {onClearFilters && (
            <Button size="sm" variant="outline" onClick={onClearFilters}>
              {EMPTY_STATE.CLEAR_FILTERS}
            </Button>
          )}
        </div>
      </div>
    );
  }

  // no-artifacts
  const body = isInbox
    ? EMPTY_STATE.NO_ARTIFACTS_INBOX_BODY
    : onCreateCard
      ? EMPTY_STATE.NO_ARTIFACTS_BODY
      : null;
  return (
    <div className="flex flex-col items-center justify-center h-full px-4 text-center gap-2 text-gray-500">
      <p className="font-medium">{EMPTY_STATE.NO_ARTIFACTS_TITLE}</p>
      {body && <p className="text-xs">{body}</p>}
      <CreateActions onCreateCard={onCreateCard} onUploadFiles={onUploadFiles} />
    </div>
  );
}
