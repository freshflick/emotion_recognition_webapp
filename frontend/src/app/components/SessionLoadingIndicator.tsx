import type { ReactNode } from "react";
import { useSessions } from "../contexts/SessionsContext";
import { LoadingPanel } from "./LoadingPanel";

export function SessionLoadingIndicator({ children }: { children?: ReactNode }) {
  const { isLoadingSessions, sessionsError, refreshSessions } = useSessions();
  if (isLoadingSessions) return <LoadingPanel title="Loading your recordings" />;
  if (sessionsError) {
    return (
      <div role="alert" className="empty">
        <h2>Your recordings didn’t load</h2>
        <p>{sessionsError}</p>
        <button type="button" className="btn" onClick={() => void refreshSessions()}>Try again</button>
      </div>
    );
  }
  return <>{children}</>;
}
