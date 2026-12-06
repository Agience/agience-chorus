/**
 * WorkspacePage
 *
 * Route-level page for the main authenticated workspace experience.
 * Delegates layout to MainLayout, which owns:
 * - HeaderBar (global top bar)
 * - SearchPanel and WorkspacePanel (the two panels)
 * - FooterBar (global footer)
 */

import MainLayout from '@/components/main/MainLayout';

export default function WorkspacePage() {
  return <MainLayout />;
}
