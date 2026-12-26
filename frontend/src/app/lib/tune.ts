/**
 * Learns one person's correction to the model from the lines they've answered.
 *
 * The model may lean the same way every time, for example hearing one speaker's
 * ordinary voice as sad. Each answer pairs what it predicted with what was heard,
 * and four numbers, one per emotion, are fitted to close that gap.
 *
 * It's only used if it earns its place: the answers are split into groups, each
 * group is predicted by a fit that never saw it, and the correction is dropped
 * unless it gets more of those right than the model did alone.
 */
import type { Emotion } from "../utils/emotionEngine";

export type Probs = Record<Emotion, number>;
export type Bias = Record<Emotion, number>;
export interface Answer { probs: Probs; heard: Emotion }
export interface Tuning {
  answers: number;
  /** Right on answered lines by the model alone, and on held-out ones when tuned. */
  before: number;
  after: number;
  /** Null until there's enough to learn from, or if learning didn't help. */
  bias: Bias | null;
}

const ALL: Emotion[] = ["happy", "sad", "angry", "neutral"];
export const ENOUGH = 12;
/** At least two more right, or one in twenty, so luck can't switch it on. */
const margin = (answers: number) => Math.max(2, Math.ceil(answers / 20));
const FOLDS = 6;
/** Pulls the numbers towards zero, so a few answers can only nudge. */
const CAUTION = 4;

const none = (): Bias => ({ happy: 0, sad: 0, angry: 0, neutral: 0 });

export function adjust(probs: Probs, bias: Bias): Probs {
  const raw = ALL.map((e) => Math.max(probs[e], 1e-4) * Math.exp(bias[e]));
  const total = raw.reduce((a, b) => a + b, 0);
  return Object.fromEntries(ALL.map((e, i) => [e, raw[i] / total])) as Probs;
}

export const strongestOf = (probs: Probs): Emotion => ALL.reduce((a, b) => (probs[a] >= probs[b] ? a : b));

function fit(answers: Answer[]): Bias {
  const bias = none();
  const rate = 2 / (answers.length + CAUTION);
  for (let step = 0; step < 80; step++) {
    const pull = none();
    for (const { probs, heard } of answers) {
      const now = adjust(probs, bias);
      for (const e of ALL) pull[e] += (e === heard ? 1 : 0) - now[e];
    }
    for (const e of ALL) bias[e] += rate * (pull[e] - CAUTION * bias[e]);
  }
  return bias;
}

export function learn(answers: Answer[]): Tuning {
  const before = answers.filter((a) => strongestOf(a.probs) === a.heard).length;
  if (answers.length < ENOUGH) return { answers: answers.length, before, after: before, bias: null };
  let after = 0;
  for (let fold = 0; fold < FOLDS; fold++) {
    const bias = fit(answers.filter((_, i) => i % FOLDS !== fold));
    after += answers.filter((a, i) => i % FOLDS === fold && strongestOf(adjust(a.probs, bias)) === a.heard).length;
  }
  return { answers: answers.length, before, after, bias: after >= before + margin(answers.length) ? fit(answers) : null };
}
