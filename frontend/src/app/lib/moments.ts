/**
 * Picks the few parts of a long recording that are worth hearing again.
 *
 * A single emotion label says little: people have different resting voices, and
 * a recording that is "42% neutral" tells nobody what to do next. So a line only
 * becomes a moment for one of three reasons, and the reason is always shown:
 *
 *   mismatch  the words and the voice were read differently
 *   shift     the stretch after this line sounds unlike the stretch before it
 *   peak      unusually strong compared with the rest of this same recording
 *
 * Everything is relative to the recording itself, so a naturally flat speaker
 * and a naturally lively one are both compared with their own normal.
 */
import type { Emotion, EmotionData, Mark, Session } from "../utils/emotionEngine";
import { EMOTION_NAME, EMOTIONS } from "./format";

export type MomentKind = "mismatch" | "shift" | "peak" | "yours";

export interface Moment {
  /** The line's start second. Also the key its mark is stored under. */
  id: string;
  start: number;
  end: number;
  kind: MomentKind;
  emotion: Emotion;
  score: number;
  quote: string;
  /** Plain-language reason this was picked. */
  because: string;
  line: EmotionData;
}

export const KIND_NAME: Record<MomentKind, string> = {
  mismatch: "Words and voice disagree",
  shift: "Mood changes",
  peak: "Stands out",
  yours: "Marked by you",
};

const FEELING: Emotion[] = ["happy", "sad", "angry"];
const STRONGEST: Record<Emotion, string> = { happy: "happiest", sad: "saddest", angry: "angriest", neutral: "flattest" };
const STRONGER: Record<Emotion, string> = { happy: "happier", sad: "sadder", angry: "angrier", neutral: "flatter" };
/** Below this a line is ordinary, and an uneventful recording gets no moments. */
const MIN_SCORE = 0.55;
/** A label the model itself is unsure of is not worth anyone's time. */
const MIN_CONFIDENCE = 0.45;

export const keyOf = (line: { timestamp: number }) => String(Math.round(line.timestamp));

/** Where a line ends, for rows saved before the end was stored. */
export function endOf(lines: EmotionData[], i: number, duration: number): number {
  const line = lines[i];
  if (line.end && line.end > line.timestamp) return line.end;
  const next = lines[i + 1]?.timestamp ?? Infinity;
  return Math.max(line.timestamp + 1, Math.min(next, line.timestamp + 8, duration || Infinity));
}

/** The label to trust: the listener's, when they gave one. */
export function heardAs(line: EmotionData, mark?: Mark): Emotion {
  return mark?.heard ?? line.dominantEmotion;
}

function mean(lines: EmotionData[], e: Emotion): number {
  return lines.reduce((sum, l) => sum + l.fused[e], 0) / (lines.length || 1);
}

function strongest(lines: EmotionData[]): Emotion {
  return EMOTIONS.reduce((a, b) => (mean(lines, a) >= mean(lines, b) ? a : b));
}

type Reason = Pick<Moment, "kind" | "emotion" | "score" | "because">;

function mismatch(line: EmotionData): Reason | null {
  const voice = line.audioEmotion;
  const words = line.textEmotion;
  if (!voice || !words || voice.label === words.label) return null;
  const sure = Math.min(voice.confidence, words.confidence);
  if (sure < MIN_CONFIDENCE) return null;
  const bothFeeling = voice.label !== "neutral" && words.label !== "neutral";
  return {
    kind: "mismatch",
    emotion: voice.label,
    score: 0.32 + sure * 0.5 + (bothFeeling ? 0.15 : 0) - (voice.label === "neutral" ? 0.08 : 0),
    because: `The words read as ${words.label}, the voice as ${voice.label}.`,
  };
}

function shift(lines: EmotionData[], i: number): Reason | null {
  if (i < 3 || i > lines.length - 3) return null;
  const before = lines.slice(Math.max(0, i - 4), i);
  const after = lines.slice(i, i + 4);
  const from = strongest(before);
  const to = strongest(after);
  if (from === to) return null;
  const distance = EMOTIONS.reduce((sum, e) => sum + Math.abs(mean(after, e) - mean(before, e)), 0) / 2;
  if (distance < 0.3) return null;
  return {
    kind: "shift",
    emotion: to,
    // Settling back down is a change too, but rarely the one worth hearing.
    score: 0.3 + distance - (to === "neutral" ? 0.25 : 0),
    because: `Goes from mostly ${from} to mostly ${to} here.`,
  };
}

function peak(lines: EmotionData[], i: number): Reason | null {
  const line = lines[i];
  const e = line.dominantEmotion;
  if (!FEELING.includes(e) || line.fused[e] < MIN_CONFIDENCE) return null;
  const usual = mean(lines, e);
  const spread = Math.sqrt(lines.reduce((sum, l) => sum + (l.fused[e] - usual) ** 2, 0) / lines.length);
  const above = Math.min(3, (line.fused[e] - usual) / Math.max(spread, 0.12));
  if (lines.length > 3 && above < 1) return null;
  const top = lines.every((l) => l.fused[e] <= line.fused[e]);
  return {
    kind: "peak",
    emotion: e,
    score: line.fused[e] * 0.5 + above * 0.13,
    because: top ? `The ${STRONGEST[e]} part of the recording.` : `Sounds much ${STRONGER[e]} than the rest of the recording.`,
  };
}

/** A handful for a short call and never more than a dozen, however long it runs. */
export function budgetFor(duration: number): number {
  return Math.min(12, Math.ceil(duration / 150) + 2);
}

export function findMoments(session: Pick<Session, "emotionData" | "duration" | "marks">): Moment[] {
  const { duration, marks = {} } = session;
  const lines = [...session.emotionData].sort((a, b) => a.timestamp - b.timestamp);
  const build = (i: number, reason: Reason): Moment => ({
    ...reason,
    id: keyOf(lines[i]),
    start: lines[i].timestamp,
    // A two-second reply is hard to judge without a little of what follows.
    end: Math.max(endOf(lines, i, duration), Math.min(lines[i].timestamp + 4, duration || Infinity)),
    quote: lines[i].transcript?.trim() ?? "",
    line: lines[i],
  });

  const candidates = lines.flatMap((line, i) => {
    if (!line.transcript?.trim() || marks[keyOf(line)]?.hidden) return [];
    const reasons = [mismatch(line), peak(lines, i), shift(lines, i)].filter((r): r is Reason => r !== null && r.score >= MIN_SCORE);
    if (!reasons.length) return [];
    // Listed from the most telling reason to the least. A line that qualifies
    // twice is a stronger moment, but only the best reason is worth reading.
    const score = Math.max(...reasons.map((r) => r.score)) + (reasons.length - 1) * 0.1;
    return [build(i, { ...reasons[0], score })];
  });

  // Two moments seconds apart are one moment, so keep the stronger and move on.
  const gap = Math.max(12, duration / 40);
  const picked: Moment[] = [];
  for (const m of candidates.sort((a, b) => b.score - a.score)) {
    if (picked.length >= budgetFor(duration)) break;
    if (picked.every((p) => Math.abs(p.start - m.start) >= gap)) picked.push(m);
  }

  lines.forEach((line, i) => {
    const id = keyOf(line);
    if (marks[id]?.added && !picked.some((p) => p.id === id)) {
      picked.push(build(i, { kind: "yours", emotion: line.dominantEmotion, score: 1, because: "You marked this line." }));
    }
  });
  return picked.sort((a, b) => a.start - b.start);
}

/** How much listening the moments add up to. */
export const lengthOf = (moments: Moment[]) => moments.reduce((sum, m) => sum + (m.end - m.start), 0);

/** One sentence a person could say out loud about the recording. */
export function summarise(session: Session, moments: Moment[]): string {
  if (!session.emotionData.length) return "Nobody was analysed in this recording, so there is only a transcript.";
  if (!moments.length) return `Nothing stood out. It stays mostly ${session.summary.dominantEmotion} throughout.`;
  const clash = moments.filter((m) => m.kind === "mismatch").length;
  const turns = moments.filter((m) => m.kind === "shift").length;
  const parts = [`Mostly ${session.summary.dominantEmotion}`];
  if (clash) parts.push(`${clash === 1 ? "one line" : `${clash} lines`} where words and voice disagree`);
  if (turns) parts.push(`${turns === 1 ? "one change" : `${turns} changes`} of mood`);
  if (!clash && !turns) parts.push(`${moments.length === 1 ? "one line that stands" : `${moments.length} lines that stand`} out`);
  return parts.length === 3 ? `${parts[0]}, with ${parts[1]} and ${parts[2]}.` : `${parts[0]}, with ${parts[1]}.`;
}

export { EMOTION_NAME };
