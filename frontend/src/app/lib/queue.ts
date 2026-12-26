import type { Session } from "../utils/emotionEngine";
import { findMoments, type Moment } from "./moments";

export interface QueueItem {
  key: string;
  session: Session;
  moment: Moment;
}

/** Moments nobody has answered yet, newest recording first, in the order they were said. */
export function waiting(sessions: Session[], skipped: ReadonlySet<string> = new Set()): QueueItem[] {
  return [...sessions]
    .sort((a, b) => b.timestamp - a.timestamp)
    .flatMap((session) =>
      findMoments(session)
        .filter((m) => !session.marks?.[m.id]?.verdict)
        .map((moment) => ({ key: `${session.id}:${moment.id}`, session, moment })),
    )
    .filter((item) => !skipped.has(item.key));
}
