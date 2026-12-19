// routes/ArtifactPath.tsx
//
// The one-segment route (`/:artifactId?`) opens a workspace or artifact by its id. Every artifact
// id is a UUID, so a segment that is not one (`/account`, `/approvals`) names no artifact, and the
// not-found view is shown in place of a workspace view that would never load. The bare `/` on a
// narrow screen (a phone) opens the phone Facet; a link to an artifact opens it here at any width.

import type { ReactNode } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useNarrowViewport } from '../hooks/useNarrowViewport';
import NotFound from '../pages/NotFound';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isArtifactId(segment: string): boolean {
  return UUID.test(segment);
}

export default function ArtifactPath({ children }: { children: ReactNode }) {
  const { artifactId } = useParams();
  const narrow = useNarrowViewport();
  if (artifactId && !isArtifactId(artifactId)) return <NotFound />;
  if (!artifactId && narrow) return <Navigate to="/phone" replace />;
  return <>{children}</>;
}
