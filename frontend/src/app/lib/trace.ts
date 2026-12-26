/**
 * Turns a recording into the line a seismograph would draw.
 *
 * Time runs along one long spiral. Wrapped on a drum it is a helix; cut and
 * laid flat it is a page of rows. Both come from the same samples, which is
 * what lets one turn into the other.
 */
import { PEAKS_PER_SEC, type Emotion, type Session } from "../utils/emotionEngine";
import { endOf, heardAs, keyOf } from "./moments";

export interface Trace {
  duration: number;
  /** Seconds in one turn of the drum, which is also one row of the page. */
  turn: number;
  turns: number;
  /** Swing of the pen at each sample, -1 to 1. */
  swing: Float32Array;
  /** Samples per second. */
  rate: number;
  /** False when there was no loudness to draw and the transcript stood in. */
  measured: boolean;
}

/** The parts of a recording a trace needs, so an unfinished one can be drawn too. */
type Drawable = Pick<Session, "peaks" | "duration" | "transcript">;

const TURNS = [5, 10, 15, 20, 30, 60, 90, 120, 180, 240, 300, 600];

/** A row length people can read off, that keeps the page to a sensible height. */
export function turnFor(duration: number, maxTurns = 11): number {
  return TURNS.find((t) => duration / t <= maxTurns) ?? Math.ceil(duration / maxTurns / 60) * 60;
}

/** Repeatable noise, so a trace never changes shape between frames or visits. */
function noise(i: number): number {
  const x = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Older recordings have no loudness, so pace of speech stands in for it. */
function fromTranscript(session: Drawable): number[] {
  const out = new Array(Math.max(1, Math.ceil(session.duration * PEAKS_PER_SEC))).fill(3);
  session.transcript.forEach((entry, i) => {
    const words = entry.transcript.trim().split(/\s+/).filter(Boolean).length;
    if (!words) return;
    const start = entry.offsetSecs ?? entry.timestamp;
    const next = session.transcript[i + 1];
    const end = Math.min(next ? (next.offsetSecs ?? next.timestamp) : session.duration, start + Math.max(1.5, words / 2.4));
    for (let k = Math.floor(start * PEAKS_PER_SEC); k < end * PEAKS_PER_SEC && k < out.length; k++) {
      out[k] = 30 + noise(k) * 45;
    }
  });
  return out;
}

export function buildTrace(session: Drawable, maxTurns?: number): Trace {
  const measured = Boolean(session.peaks?.length);
  const peaks = measured ? session.peaks! : fromTranscript(session);
  const duration = Math.max(1, session.duration || peaks.length / PEAKS_PER_SEC);
  const turn = turnFor(duration, maxTurns);
  // Enough pen strokes to read as a trace, few enough to redraw every frame.
  const rate = Math.min(24, 420 / turn);
  const sorted = [...peaks].sort((a, b) => a - b);
  const loud = Math.max(12, sorted[Math.floor(sorted.length * 0.97)] ?? 1);
  const swing = new Float32Array(Math.ceil(duration * rate));
  for (let i = 0; i < swing.length; i++) {
    const from = Math.floor((i / rate) * PEAKS_PER_SEC);
    const to = Math.max(from + 1, Math.floor(((i + 1) / rate) * PEAKS_PER_SEC));
    let level = 0;
    for (let k = from; k < to; k++) level = Math.max(level, peaks[k] ?? 0);
    const size = Math.min(1, level / loud);
    swing[i] = (i % 2 ? 1 : -1) * (0.03 + size * size * (0.35 + 0.65 * noise(i)));
  }
  return { duration, turn, turns: Math.max(1, Math.ceil(duration / turn - 0.001)), swing, rate, measured };
}

export interface Span {
  start: number;
  end: number;
  emotion: Emotion;
  /** Moments stand out; the rest is only tinted when asked for. */
  id?: string;
}

/** Every analysed line as a coloured stretch of the trace. */
export function spansOf(session: Session): Span[] {
  return session.emotionData.map((line, i) => ({
    start: line.timestamp,
    end: endOf(session.emotionData, i, session.duration),
    emotion: heardAs(line, session.marks?.[keyOf(line)]),
  }));
}
