import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import CreateTypeList from './CreateTypeList';

type CardTypePickerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (contentType: string) => void;
};

/** The create dialog: the create list, in a dialog. */
export default function CardTypePickerDialog({
  open,
  onOpenChange,
  onSelect,
}: CardTypePickerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Create an artifact</DialogTitle>
          <DialogDescription>
            Pick an artifact type to create.
          </DialogDescription>
        </DialogHeader>
        <CreateTypeList onSelect={onSelect} />
      </DialogContent>
    </Dialog>
  );
}
