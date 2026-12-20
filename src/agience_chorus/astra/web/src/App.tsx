import './App.css';
import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Toaster } from './components/ui/sonner';
import SessionEndResume from './auth/SessionEndResume';

import { AuthProvider } from './context/auth/AuthProvider';
import { PreferencesProvider } from './context/preferences/PreferencesProvider';
import { WorkspacesProvider } from './context/workspaces/WorkspacesProvider';

import LoginProtected from './auth/LoginProtected';
import { ContentTypesProvider } from './context/contenttypes/ContentTypesProvider';
import { ShareProvider } from './context/share/ShareProvider';
import { LinksProvider } from './context/links/LinksProvider';

import Login from './pages/Login';
import Privacy from './pages/Privacy';
import WorkspacePage from './pages/WorkspacePage';
import Terms from './pages/Terms';
import NotFound from './pages/NotFound';
import ArtifactPath from './routes/ArtifactPath';
import { WorkspaceProvider } from './context/workspace/WorkspaceProvider';
import { CollectionsProvider } from './context/collections/CollectionsProvider';
import { ShortcutsProvider } from './context/shortcuts/ShortcutsProvider';
import KeyboardShortcutsDialog from './components/modals/KeyboardShortcutsDialog';
import OriginSessionNotice from './components/auth/OriginSessionNotice';
import { DialogProvider } from './context/dialog/DialogProvider';
import RecoveryCodePrompt from './auth/RecoveryCodePrompt';

import { getSetupStatus } from './api/setup';

const AuthCallback = lazy(() => import('./routes/AuthCallback'));
const OAuthCallback = lazy(() => import('./pages/OAuthCallback'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const SetupWizard = lazy(() => import('./pages/SetupWizard'));
const InviteClaimPage = lazy(() => import('./pages/InviteClaimPage'));
const PhoneFacet = lazy(() => import('./phone/PhoneFacet'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
// The converse facet of crystal.workbench — the crystal layer's visible face (§12).
const Workbench = lazy(() => import('./pages/Workbench'));

const Spinner = () => (
  <div className="min-h-screen flex items-center justify-center">
    <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-gray-900" />
  </div>
);

/**
 * Captures legacy ?grant_key=xxx URLs and redirects to /invite/:token.
 * The /invite claim page handles auth + claim + redirect.
 */
function GrantKeyCapture() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const grantKey = params.get('grant_key');
    if (!grantKey) return;
    navigate(`/invite/${grantKey}`, { replace: true });
  }, [location.search, navigate]);

  return null;
}

/**
 * Setup detection — checks if the platform needs first-boot setup.
 * If needs_setup is true, all routes redirect to the setup wizard.
 */
function SetupGate({ children }: { children: React.ReactNode }) {
  const [checking, setChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const checkStatus = useCallback(() => {
    setChecking(true);
    getSetupStatus()
      .then((status) => {
        setNeedsSetup(status.needs_setup);
        setChecking(false);
        if (status.needs_setup && !location.pathname.startsWith('/setup')) {
          navigate('/setup', { replace: true });
        }
      })
      .catch(() => {
        setChecking(false);
      });
  }, [location.pathname, navigate]);

  useEffect(() => {
    checkStatus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Listen for setup-complete event from SetupWizard.
  // The event itself is authoritative — no re-fetch needed.
  // SetupWizard already cleared the interval, stored the token, and will navigate.
  // Just flip the flag so SetupGate renders children without the spinner flash.
  useEffect(() => {
    const handler = () => {
      setNeedsSetup(false);
      setChecking(false);
    };
    window.addEventListener('setup-complete', handler);
    return () => window.removeEventListener('setup-complete', handler);
  }, []);

  if (checking) return <Spinner />;

  // If setup needed and not on setup page, redirect
  if (needsSetup && !location.pathname.startsWith('/setup')) {
    return <Navigate to="/setup" replace />;
  }

  return <>{children}</>;
}

function AppRoutes() {
  return (
    <SetupGate>
      <Routes>
        {/* Setup wizard (first-boot) */}
        <Route
          path="/setup"
          element={
            <Suspense fallback={<Spinner />}>
              <SetupWizard />
            </Suspense>
          }
        />

        {/* Public Routes */}
        <Route path="/login" element={<Login />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route
          path="/reset-password"
          element={
            <Suspense fallback={<Spinner />}>
              <ResetPassword />
            </Suspense>
          }
        />
        <Route
          path="/verify-email"
          element={
            <Suspense fallback={<Spinner />}>
              <VerifyEmail />
            </Suspense>
          }
        />
        <Route path="/auth/error" element={<Login />} />
        <Route
          path="/auth/callback"
          element={
            <Suspense fallback={<Spinner />}>
              <AuthCallback />
            </Suspense>
          }
        />
        <Route
          path="/oauth/callback"
          element={
            <Suspense fallback={<Spinner />}>
              <OAuthCallback />
            </Suspense>
          }
        />

        <Route path="/invite/:token" element={
          <Suspense fallback={<Spinner />}>
            <InviteClaimPage />
          </Suspense>
        } />

        {/* One route for `/` and `/:artifactId`, so opening a workspace (which puts its id in
            the route) keeps the workspace tree mounted. */}
        <Route path="/:artifactId?" element={
          <ArtifactPath>
          <LoginProtected>
            <ContentTypesProvider>
              <CollectionsProvider>
                <WorkspacesProvider>
                  <WorkspaceProvider>
                    {/* Share any artifact, from its window or context menu (FR-030). */}
                    <ShareProvider>
                      {/* The named links of any artifact, from its context menu. */}
                      <LinksProvider>
                        <WorkspacePage />
                      </LinksProvider>
                    </ShareProvider>
                    </WorkspaceProvider>
                </WorkspacesProvider>
              </CollectionsProvider>
            </ContentTypesProvider>
          </LoginProtected>
          </ArtifactPath>
        } />
        {/* The phone Facet (phone/PhoneFacet): the installable app's start URL. Static segment,
            so it ranks above the /:artifactId dynamic route. */}
        <Route path="/phone" element={
          <LoginProtected>
            <ContentTypesProvider>
              <CollectionsProvider>
                <WorkspacesProvider addressed={false}>
                  <WorkspaceProvider>
                    <ShareProvider>
                      <Suspense fallback={<Spinner />}>
                        <PhoneFacet />
                      </Suspense>
                    </ShareProvider>
                  </WorkspaceProvider>
                </WorkspacesProvider>
              </CollectionsProvider>
            </ContentTypesProvider>
          </LoginProtected>
        } />
        {/* crystal.workbench — converse (lumen tekton) + the activated crystal panel.
            Static segment, so it ranks above the /:artifactId dynamic route. */}
        <Route path="/workbench" element={
          <LoginProtected>
            <Suspense fallback={<Spinner />}>
              <Workbench />
            </Suspense>
          </LoginProtected>
        } />
        <Route path="/settings" element={
          <LoginProtected>
            <Suspense fallback={<Spinner />}>
              <SettingsPage />
            </Suspense>
          </LoginProtected>
        } />
        {/* Any other path: no page here, with a link home. */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </SetupGate>
  );
}

export default function App() {
  useEffect(() => {
    const guard = (e: DragEvent) => {
      const hasFiles = e.dataTransfer?.types?.includes('Files');
      if (!hasFiles) return;
      const path = (e.composedPath?.() ?? []) as Element[];
      const insideWorkspace = path.some(
        (el) =>
          el instanceof HTMLElement &&
          (el.dataset?.acceptDrop === 'workspace' ||
           el.closest?.('[data-accept-drop="workspace"]'))
      );
      if (!insideWorkspace) e.preventDefault();
    };
    window.addEventListener('dragover', guard, { capture: true });
    window.addEventListener('drop', guard, { capture: true });
    return () => {
      window.removeEventListener('dragover', guard, { capture: true });
      window.removeEventListener('drop', guard, { capture: true });
    };
  }, []);

  return (
    <AuthProvider>
      <PreferencesProvider>
        <ShortcutsProvider>
          <DialogProvider>
            <BrowserRouter>
              <GrantKeyCapture />
              <Toaster />
              <SessionEndResume />
              <OriginSessionNotice />
              <KeyboardShortcutsDialog />
              <RecoveryCodePrompt />
              <Suspense fallback={<Spinner />}>
                <AppRoutes />
              </Suspense>
            </BrowserRouter>
          </DialogProvider>
        </ShortcutsProvider>
      </PreferencesProvider>
    </AuthProvider>
  );
}
