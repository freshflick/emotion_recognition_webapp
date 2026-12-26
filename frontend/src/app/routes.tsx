import { createBrowserRouter, Navigate, Outlet, useLocation } from "react-router";
import { useEffect } from "react";
import { Root } from "./components/Root";
import { Library } from "./components/Library";
import { Review, SampleReview } from "./components/Review";
import { Find } from "./components/Find";
import { Welcome } from "./components/Welcome";
import { LiveRecording } from "./components/LiveRecording";
import { FileAnalysis } from "./components/FileAnalysis";
import { Analytics } from "./components/Analytics";
import { Settings } from "./components/Settings";
import { Profile } from "./components/Profile";
import { Login } from "./components/Login";
import { ResetPassword } from "./components/ResetPassword";
import { useAuth } from "./contexts/AuthContext";
import { LoadingPanel } from "./components/LoadingPanel";

// Restoring a Supabase session is asynchronous. Without this gate, a page
// refresh would briefly see isAuthenticated === false and bounce a signed-in
// user to /login before the session resolves.
function AuthPending() {
  return (
    <main className="page centre"><LoadingPanel title="Checking your sign-in" /></main>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, isRecoverySession, validateSession } = useAuth();
  if (isLoading) return <AuthPending />;
  if (isRecoverySession) return <Navigate to="/reset-password" replace />;
  return isAuthenticated ? <SessionGuard validateSession={validateSession}>{children}</SessionGuard> : <Navigate to="/login" replace />;
}

/** The front door: the app for members, an introduction for everyone else. */
function Home() {
  const { isAuthenticated, isLoading, isRecoverySession } = useAuth();
  const { pathname } = useLocation();
  if (!isLoading && !isAuthenticated && !isRecoverySession && pathname === "/") return <Welcome />;
  return <RequireAuth><Root /></RequireAuth>;
}

/** The sample needs no account, but keeps the dock for people who have one. */
function Open() {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) return <AuthPending />;
  return isAuthenticated ? <Root /> : <main className="page"><Outlet /></main>;
}

function SessionGuard({ children, validateSession }: { children: React.ReactNode; validateSession: () => Promise<boolean> }) {
  const location = useLocation();
  useEffect(() => {
    void validateSession();
  }, [location.pathname, validateSession]);
  return <>{children}</>;
}

function RedirectIfAuthed() {
  const { isAuthenticated, isLoading, isRecoverySession } = useAuth();
  if (isLoading) return <AuthPending />;
  if (isRecoverySession) return <Navigate to="/reset-password" replace />;
  return isAuthenticated ? <Navigate to="/" replace /> : <Login />;
}

function RecoveryRoute() {
  const { isLoading, isAuthenticated, isRecoverySession } = useAuth();
  if (isLoading) return <AuthPending />;
  if (!isAuthenticated || !isRecoverySession) return <Navigate to="/login" replace />;
  return <ResetPassword />;
}

export const router = createBrowserRouter([
  {
    path: "/login",
    Component: RedirectIfAuthed,
  },
  {
    path: "/reset-password",
    Component: RecoveryRoute,
  },
  {
    path: "/",
    element: <Home />,
    children: [
      { index: true, Component: Library },
      { path: "r/:id", Component: Review },
      { path: "find", Component: Find },
      { path: "live", Component: LiveRecording },
      { path: "upload", Component: FileAnalysis },
      // The PDF library is large and only needed here.
      { path: "reports", lazy: async () => ({ Component: (await import("./components/Reports")).Reports }) },
      { path: "analytics", Component: Analytics },
      { path: "settings", Component: Settings },
      { path: "profile", Component: Profile },
    ],
  },
  {
    element: <Open />,
    children: [{ path: "/sample", Component: SampleReview }],
  },
  // The front page again, for people who are already signed in.
  { path: "/welcome", Component: Welcome },
  { path: "*", element: <Navigate to="/" replace /> },
]);
