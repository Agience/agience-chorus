// pages/NotFound.tsx
//
// What the app shows at a path that is no page of its own and no artifact id: a plain note and a
// link home, so a mistyped or old address never opens a workspace view that cannot load.

import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">No page here</h1>
      <p className="text-sm text-muted-foreground">This address does not open anything in Agience.</p>
      <Link to="/" className="text-sm underline">Go to your workspaces</Link>
    </main>
  );
}
