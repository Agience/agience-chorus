import { useMemo, useState } from 'react';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getCreatableTypes, type ContentTypeDefinition } from '@/registry/content-types';
import { sortedBy } from '@/display-state/lists';

type CardTypePickerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (contentType: string) => void;
};

/** The create list: the everyday types (each type says so in its `ui.everyday`) first, the rest
 * under one More group shown on request, each part by label. */
export default function CardTypePickerDialog({
  open,
  onOpenChange,
  onSelect,
}: CardTypePickerDialogProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const types = useMemo(
    () => sortedBy(getCreatableTypes(), (type) => (type.everyday ? 0 : 1), (type) => type.label),
    [],
  );
  // The More group opens where the everyday types end, when the list has both.
  const moreAt = types.findIndex((t, i) => !t.everyday && i > 0 && types[i - 1].everyday);

  const tile = (type: ContentTypeDefinition) => {
    const TypeIcon = type.icon;
    return (
      <button
        key={type.content_type}
        type="button"
        onClick={() => onSelect(type.content_type)}
        title={type.content_type}
        className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-400 hover:bg-slate-50"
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
      </button>
    );
  };
  const grid = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Create an artifact</DialogTitle>
          <DialogDescription>
            Pick an artifact type to create.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
          <div className={grid}>{(moreAt < 0 ? types : types.slice(0, moreAt)).map(tile)}</div>
          {moreAt > 0 && (
            <>
              <button
                type="button"
                aria-expanded={moreOpen}
                aria-controls="create-more-types"
                onClick={() => setMoreOpen((v) => !v)}
                className="text-sm font-medium text-slate-600 hover:text-slate-900"
              >
                {moreOpen ? 'Fewer types' : 'More types'}
              </button>
              {moreOpen && <div id="create-more-types" className={grid}>{types.slice(moreAt).map(tile)}</div>}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
