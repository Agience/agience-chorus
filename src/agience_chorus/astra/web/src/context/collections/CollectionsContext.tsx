import { createStrictContext } from '../../utils/createStrictContext';
import type { CollectionResponse } from '../../api/types/collection';

export interface CollectionsContextType {
  /** The collections the person can reach, as Mantle lists them (with Crystal's marks). */
  collections: CollectionResponse[];
  addSharedCollection: (name: string) => Promise<void>;
  isEditModalOpen: boolean;
  openEditModal: () => void;
  closeEditModal: () => void;
  isLoading: boolean;
}

export const [CollectionsContext, useCollections] = createStrictContext<CollectionsContextType>('CollectionsContext');
