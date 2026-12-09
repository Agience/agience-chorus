// routes/ArtifactPath.tsx
//
// The one-segment route (`/:artifactId?`) opens a workspace or artifact by its id. Every artifact
// id is a UUID, so a segment that is not one (`/account`, `/approvals`) names no artifact, and the
// not-found view is shown in place of a workspace view that would never load.

import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import NotFound from '../pages/NotFound';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isArtifactId(segment: string): boolean {
  return UUID.test(segment);
}

export default function ArtifactPath({ children }: { children: ReactNode }) {
  const { artifactId } = useParams();
  if (artifactId && !isArtifactId(artifactId)) return <NotFound />;
  return <>{children}</>;
}
