import { useCallback, useRef } from "react";
import { toast } from "sonner";
import { ApiError, updateReport } from "../api/client";
import { updateSession, type Mark, type Session } from "../utils/emotionEngine";
import { isSample } from "./player";

/** Drop empty fields, so an untouched line leaves nothing behind. */
function tidy(mark: Mark): Mark | null {
  const kept = Object.fromEntries(Object.entries(mark).filter(([, v]) => v !== undefined && v !== "" && v !== false));
  return Object.keys(kept).length ? (kept as Mark) : null;
}

type Patch = { title?: string; marks?: Session["marks"] };

function send({ id, patch }: { id: string; patch: Patch }) {
  updateReport(id, patch).catch((error: unknown) => {
    const gone = error instanceof ApiError && (error.status === 404 || error.status === 405);
    toast.error(gone ? "Notes can't be saved for this recording yet." : "Your change wasn't saved. Check your connection.");
  });
}

/**
 * Save notes and corrections. The change shows at once, and reaches the server
 * after a short pause in typing.
 */
export function useMarks(session: Session | null, onLocal?: (patch: Partial<Session>) => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const waiting = useRef<{ id: string; patch: Patch } | null>(null);

  const save = useCallback((patch: Patch) => {
    if (!session) return;
    if (onLocal) return onLocal(patch);
    updateSession(session.id, patch);
    if (isSample(session) || session.id.startsWith("local-")) return;
    if (waiting.current && waiting.current.id !== session.id) send(waiting.current);
    waiting.current = {
      id: session.id,
      patch: { ...(waiting.current?.id === session.id ? waiting.current.patch : {}), ...patch },
    };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (waiting.current) send(waiting.current);
      waiting.current = null;
    }, 700);
  }, [session, onLocal]);

  const mark = useCallback((id: string, change: Partial<Mark>) => {
    if (!session) return;
    const marks = { ...session.marks };
    const next = tidy({ ...marks[id], ...change });
    if (next) marks[id] = next;
    else delete marks[id];
    save({ marks });
  }, [session, save]);

  return { mark, rename: useCallback((title: string) => save({ title: title.trim().slice(0, 120) }), [save]) };
}
