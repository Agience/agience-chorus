// components/browser/FilterChips.tsx
import { EyeOff, File, FileCode, FileText, Grid3X3, Image, List, Video } from 'lucide-react';
import type { ViewChip, ViewCount } from '../../api/collections';
import { countOf } from '../../utils/countOf';

type ViewOption = 'grid' | 'list';

interface FilterChipsProps {
  /** The chips the container's view offers (archived, closed), each with its count. */
  chips: ViewChip[];
  /** The kinds among the members shown, most first, each with its count. */
  kinds: ViewCount[];
  activeStates: Set<string>;
  activeContentTypes: Set<string>;
  hiddenContentTypes: Set<string>;
  viewMode?: ViewOption;
  onViewModeChange?: (mode: ViewOption) => void;
  onStateToggle: (state: string) => void;
  onContentTypeToggle: (contentType: string) => void;
  onHiddenContentTypeToggle: (contentType: string) => void;
  onClearAll: () => void;
}

export default function FilterChips({
  chips,
  kinds,
  activeStates,
  activeContentTypes,
  hiddenContentTypes,
  viewMode,
  onViewModeChange,
  onStateToggle,
  onContentTypeToggle,
  onHiddenContentTypeToggle,
  onClearAll,
}: FilterChipsProps) {
  // Get icon for content type
  const getContentTypeIcon = (contentType: string) => {
    switch (contentType) {
      case 'image':
        return <Image className="h-3 w-3" />;
      case 'video':
        return <Video className="h-3 w-3" />;
      case 'pdf':
        return <FileText className="h-3 w-3" />;
      case 'document':
        return <FileCode className="h-3 w-3" />;
      default:
        return <File className="h-3 w-3" />;
    }
  };
  
  // Get display name for content type
  const getContentTypeLabel = (contentType: string) => {
    switch (contentType) {
      case 'image':
        return 'Images';
      case 'video':
        return 'Videos';
      case 'pdf':
        return 'PDFs';
      case 'document':
        return 'Docs';
      default: {
        const words = contentType.replace(/[-_.]+/g, ' ');
        return words.charAt(0).toUpperCase() + words.slice(1);
      }
    }
  };
  
  // Get color for state
  const getStateColor = (state: string, active: boolean) => {
    if (!active) return 'bg-gray-100 text-gray-600 hover:bg-gray-200';

    switch (state) {
      case 'archived':
        return 'bg-gray-200 text-gray-700 ring-2 ring-gray-400';
      default:
        return 'bg-gray-100 text-gray-700 ring-2 ring-gray-300';
    }
  };
  
  const states = chips;
  // The six kinds the view counts most of.
  const contentTypes = kinds.slice(0, 6).map(({ key, count }) => ({ key, label: getContentTypeLabel(key), count }));

  const hasActiveFilters = activeStates.size > 0 || activeContentTypes.size > 0 || hiddenContentTypes.size > 0;
  const showViewToggle = viewMode !== undefined && onViewModeChange !== undefined;
  
  return (
    <div className="h-10 px-4 bg-gray-100 border-b border-gray-200 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap min-w-0 scrollbar-thin">
        {/* State Filters */}
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-gray-600 mr-1">Show:</span>
          {states.map(state => {
            const on = activeStates.has(state.key);
            // A chip with nothing to show cannot be turned on; one that is on can always be turned
            // off, even once its count drops to 0 (a restore empties Archived while it is shown).
            const unavailable = state.count === 0 && !on;
            return (
            <button
              key={state.key}
              onClick={() => onStateToggle(state.key)}
              disabled={unavailable}
              aria-pressed={on}
              className={`
                px-2 py-1 text-xs font-medium rounded-full transition-all
                ${unavailable ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
                ${getStateColor(state.key, on)}
              `}
              title={`${state.label}: ${countOf(state.count, 'artifact')}`}
            >
              {state.label} <span className="opacity-70">({state.count})</span>
            </button>
            );
          })}
        </div>
        
        {/* Divider */}
        {contentTypes.length > 0 && (
          <div className="h-4 w-px bg-gray-300" />
        )}
        
        {/* MIME Type Filters */}
        {contentTypes.length > 0 && (
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-gray-500 mr-1">Focus:</span>
            {contentTypes.map(type => (
              <button
                key={type.key}
                onClick={() => onContentTypeToggle(type.key)}
                className={`
                  flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full transition-all
                  ${activeContentTypes.has(type.key)
                    ? 'bg-purple-100 text-purple-700 ring-2 ring-purple-300'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }
                `}
                title={`${type.label}: ${countOf(type.count, 'artifact')}`}
              >
                {getContentTypeIcon(type.key)}
                <span>{type.label}</span>
                <span className="opacity-70">({type.count})</span>
              </button>
            ))}
          </div>
        )}

        {contentTypes.length > 0 && (
          <>
            <div className="h-4 w-px bg-gray-300" />
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-gray-500 mr-1">Hide:</span>
              {contentTypes.map(type => (
                <button
                  key={`hidden-${type.key}`}
                  onClick={() => onHiddenContentTypeToggle(type.key)}
                  className={
                    `flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full transition-all ${hiddenContentTypes.has(type.key)
                      ? 'bg-rose-100 text-rose-700 ring-2 ring-rose-300'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`
                  }
                  title={`${hiddenContentTypes.has(type.key) ? 'Show' : 'Hide'} ${type.label}`}
                >
                  <EyeOff className="h-3 w-3" />
                  <span>{type.label}</span>
                </button>
              ))}
            </div>
          </>
        )}
        
        {/* Clear All Filters */}
        {hasActiveFilters && (
          <>
            <div className="h-4 w-px bg-gray-300" />
            <button
              onClick={onClearAll}
              className="px-2 py-1 text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors"
            >
              Clear filters
            </button>
          </>
        )}
      </div>

      {showViewToggle && (
        <div className="flex flex-shrink-0 items-center rounded border border-gray-300 bg-white p-0.5" role="group" aria-label="Workspace view mode">
          <button
            type="button"
            aria-label="Grid view"
            aria-pressed={viewMode === 'grid'}
            onClick={() => onViewModeChange('grid')}
            className={`h-6 w-6 rounded flex items-center justify-center ${viewMode === 'grid' ? 'bg-blue-100 text-blue-700' : 'text-gray-500 hover:bg-gray-100'}`}
          >
            <Grid3X3 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="List view"
            aria-pressed={viewMode === 'list'}
            onClick={() => onViewModeChange('list')}
            className={`h-6 w-6 rounded flex items-center justify-center ${viewMode === 'list' ? 'bg-blue-100 text-blue-700' : 'text-gray-500 hover:bg-gray-100'}`}
          >
            <List className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
