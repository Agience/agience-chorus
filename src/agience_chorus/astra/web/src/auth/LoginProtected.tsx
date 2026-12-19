import React, { useEffect } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { popKeptPath, rememberReturnPath } from './postLoginRedirect';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

const LoginProtected: React.FC<ProtectedRouteProps> = ({ children }) => {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // A sign-in at Origin comes back to the app's root, not to the sign-in page: once signed in,
  // the page kept when the person was sent to sign in is opened.
  useEffect(() => {
    if (!isAuthenticated) return;
    const kept = popKeptPath();
    if (kept && kept !== `${location.pathname}${location.search}${location.hash}`) navigate(kept, { replace: true });
  }, [isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasGrantKeys = (() => {
    // If a grant key is present in the URL, allow entry immediately
    // (GrantKeyCapture will persist it right after mount).
    try {
      const params = new URLSearchParams(location.search);
      if (params.get('grant_key')) return true;
    } catch {
      // ignore
    }

    // Check grant_keys storage key.
    const raw = sessionStorage.getItem('grant_keys') ?? localStorage.getItem('grant_keys');
    if (!raw) return false;
    try {
      const val = JSON.parse(raw);
      return Array.isArray(val) && val.length > 0;
    } catch {
      return false;
    }
  })();

  if (loading) {
    console.log('[LoginProtected] loading — showing spinner');
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-gray-900"></div>
      </div>
    );
  }

  if (!isAuthenticated && !hasGrantKeys) {
    // The page asked for is kept across the sign-in at Origin, which router state does not survive.
    rememberReturnPath(`${location.pathname}${location.search}${location.hash}`);
    return <Navigate to="/login" replace />;
  }

  console.log('[LoginProtected] authenticated — rendering app');
  return <>{children}</>;
};

export default LoginProtected; 