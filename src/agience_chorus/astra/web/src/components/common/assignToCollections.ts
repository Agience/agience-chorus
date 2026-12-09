/** The one name for adding an artifact to collections: the right-click menu (with "…", since it
 * opens the picker), the selection toolbar and the open artifact's window all use it. */
export const ASSIGN_TO_COLLECTIONS = 'Assign to collections';

/** The picker every assign path opens: its title counts the artifacts, in sentence case, and its
 *  confirm button reads Assign. */
export function assignPicker(count: number): { title: string; confirmLabel: string } {
  return { title: `Assign ${count} artifact${count === 1 ? '' : 's'} to collections`, confirmLabel: 'Assign' };
}
