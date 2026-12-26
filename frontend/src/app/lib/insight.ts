/** The numbers behind Patterns and Reports, kept apart from how they're drawn. */
import type { Emotion, EmotionData, Mark, Session } from "../utils/emotionEngine";
import { EMOTIONS } from "./format";
import { endOf, findMoments, KIND_NAME, lengthOf, type Moment, type MomentKind } from "./moments";
import type { Mix } from "./terms";

export const FEELINGS: Emotion[] = ["happy", "sad", "angry"];

export interface Bin { time: number; mix: Mix; /** How far from neutral, 0 to 1. */ height: number; tone: Emotion }

/**
 * How a recording moves, from its first second to its last, in even steps.
 * Each step blends the lines near it, so one odd line makes a small bump.
 */
export function curveOf(session: Session, bins = 120): Bin[] {
  const lines = [...session.emotionData].sort((a, b) => a.timestamp - b.timestamp);
  const length = Math.max(1, session.duration);
  if (!lines.length) return [];
  const spans = lines.map((line, i) => ({ line, from: line.timestamp, to: endOf(lines, i, length) }));
  const reach = Math.max(3, length * 0.014);
  return Array.from({ length: bins }, (_, i) => {
    const time = (i / (bins - 1)) * length;
    const mix: Mix = { happy: 0, sad: 0, angry: 0, neutral: 0 };
    let total = 0;
    for (const { line, from, to } of spans) {
      const away = Math.max(from - time, 0, time - to) / reach;
      const weight = Math.exp(-0.5 * away * away) + 1e-9 / (1 + away);
      total += weight;
      for (const e of EMOTIONS) mix[e] += weight * line.fused[e];
    }
    for (const e of EMOTIONS) mix[e] /= total;
    return { time, mix, height: 1 - mix.neutral, tone: FEELINGS.reduce((a, b) => (mix[a] >= mix[b] ? a : b)) };
  });
}

export interface Said { session: Session; line: EmotionData }
export interface Stream { words: Emotion; voice: Emotion; lines: Said[] }

/** Every line sorted by what its words said and what its voice did. */
export function streams(sessions: Session[]): Stream[] {
  const found = new Map<string, Stream>();
  for (const session of sessions) {
    for (const line of session.emotionData) {
      if (!line.textEmotion || !line.audioEmotion || !line.transcript?.trim()) continue;
      const words = line.textEmotion.label;
      const voice = line.audioEmotion.label;
      const key = `${words}-${voice}`;
      if (!found.has(key)) found.set(key, { words, voice, lines: [] });
      found.get(key)!.lines.push({ session, line });
    }
  }
  const sure = ({ line }: Said) => Math.min(line.textEmotion!.confidence, line.audioEmotion!.confidence);
  for (const s of found.values()) s.lines.sort((a, b) => sure(b) - sure(a));
  return [...found.values()];
}

export interface Judged { session: Session; line: EmotionData; mark: Mark; confidence: number; right: boolean }

/** Lines the listener has said yes or no to. */
export function judged(sessions: Session[]): Judged[] {
  return sessions.flatMap((session) =>
    session.emotionData.flatMap((line) => {
      const mark = session.marks?.[String(Math.round(line.timestamp))];
      return mark?.verdict ? [{ session, line, mark, confidence: line.confidence, right: mark.verdict === "right" }] : [];
    }),
  );
}

export interface Overview { moments: Moment[]; listen: number; duration: number; kinds: [MomentKind, number][] }

export function overview(sessions: Session[]): Overview {
  const moments = sessions.flatMap((s) => findMoments(s));
  const kinds = new Map<MomentKind, number>();
  for (const m of moments) kinds.set(m.kind, (kinds.get(m.kind) ?? 0) + 1);
  return {
    moments,
    listen: lengthOf(moments),
    duration: sessions.reduce((sum, s) => sum + s.duration, 0),
    kinds: [...kinds].sort((a, b) => b[1] - a[1]),
  };
}

const KIND_COUNT: Record<MomentKind, (n: number) => string> = {
  mismatch: (n) => `${n} where the words and the voice disagree`,
  peak: (n) => `${n} that ${n === 1 ? "stands" : "stand"} out`,
  shift: (n) => `${n} where the mood changes`,
  yours: (n) => `${n} you marked yourself`,
};

/** "4 where the words and the voice disagree and 1 that stands out." */
export function kindsInWords(kinds: Overview["kinds"]): string {
  const parts = kinds.map(([kind, n]) => KIND_COUNT[kind](n));
  if (parts.length < 2) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

export { KIND_NAME };
