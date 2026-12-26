import type { Session } from "../utils/emotionEngine";
import { mixOf, allLines, type Mix } from "./terms";

/** How often the listener agreed with the label, across everything they checked. */
export function agreement(sessions: Session[]): { agreed: number; total: number } {
  let agreed = 0;
  let total = 0;
  for (const s of sessions) {
    for (const mark of Object.values(s.marks ?? {})) {
      if (!mark.verdict) continue;
      total++;
      if (mark.verdict === "right") agreed++;
    }
  }
  return { agreed, total };
}

export interface SessionMix {
  session: Session;
  mix: Mix;
}

/** Oldest first, so a list of them reads as time passing. */
export function mixes(sessions: Session[]): SessionMix[] {
  return [...sessions]
    .sort((a, b) => a.timestamp - b.timestamp)
    .filter((s) => s.emotionData.length)
    .map((session) => ({ session, mix: mixOf(allLines([session])) }));
}
