import { useMemo, useState } from 'react';

import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { getCreatableTypes, type ContentTypeDefinition } from '@/registry/content-types';
import { sortedBy } from '@/display-state/lists';

/** The create list, on the desktop's create dialog and the phone's Create alike: a filter field,
 * the everyday types (each type says so in its `ui.everyday`) first, and the rest under one More
 * group shown on request or as soon as the person types, each part by label. The filter is the
 * command list's own, as in the command palette. */
export default function CreateTypeList({ onSelect }: { onSelect: (contentType: string) => void }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const types = useMemo(
    () => sortedBy(getCreatableTypes(), (type) => (type.everyday ? 0 : 1), (type) => type.label),
    [],
  );
  // The More group opens where the everyday types end, when the list has both.
  const moreAt = types.findIndex((t, i) => !t.everyday && i > 0 && types[i - 1].everyday);

  const tile = (type: ContentTypeDefinition) => {
    const TypeIcon = type.icon;
    return (
      <CommandItem
        key={type.content_type}
        value={type.label}
        onSelect={() => onSelect(type.content_type)}
        title={type.content_type}
        className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-400 hover:bg-slate-50 data-[selected=true]:border-slate-400 data-[selected=true]:bg-slate-50 data-[selected=true]:text-slate-900"
      >
        <div
          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
          style={{ backgroundColor: `${type.color}20`, color: type.color }}
        >
          <TypeIcon size={18} />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900">{type.label}</div>
        </div>
      </CommandItem>
    );
  };
  const grid = 'p-0 [&_[cmdk-group-items]]:grid [&_[cmdk-group-items]]:gap-3 sm:[&_[cmdk-group-items]]:grid-cols-2 lg:[&_[cmdk-group-items]]:grid-cols-3';

  return (
    <Command label="Filter types" className="overflow-visible bg-transparent">
      <CommandInput value={typed} onValueChange={setTyped} placeholder="Filter types" aria-label="Filter types" />
      <CommandList className="max-h-[60vh] pr-1 pt-3 [&_[cmdk-list-sizer]]:space-y-3">
        <CommandEmpty>No type matches.</CommandEmpty>
        <CommandGroup className={grid}>{(moreAt < 0 ? types : types.slice(0, moreAt)).map(tile)}</CommandGroup>
        {moreAt > 0 && !typed && (
          <button
            type="button"
            aria-expanded={moreOpen}
            aria-controls="create-more-types"
            onClick={() => setMoreOpen((v) => !v)}
            // Enter here opens More, not the highlighted type.
            onKeyDown={(e) => e.stopPropagation()}
            className="text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            {moreOpen ? 'Fewer types' : 'More types'}
          </button>
        )}
        {moreAt > 0 && (moreOpen || typed) && (
          <CommandGroup id="create-more-types" className={grid}>{types.slice(moreAt).map(tile)}</CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}
