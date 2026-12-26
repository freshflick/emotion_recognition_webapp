import type { Emotion } from "../utils/emotionEngine";

export type Tone = Emotion | "pen";

interface Ripple {
  x: number;
  y: number;
  born: number;
  tone: Tone;
}

const KEY = "emphona-field";

/**
 * What the background is hearing. The drum says where sound comes from and how
 * it feels, and playback and the microphone say how loud it is.
 */
export const field = {
  x: 0.5,
  y: 0.8,
  /** Radius of the drum in pixels. Rings start at its edge. */
  r: 0,
  tone: "neutral" as Tone,
  /** Loudness now, 0 to 1. Fades by itself when nobody keeps it up. */
  energy: 0,
  ripples: [] as Ripple[],
};

/** Send one ring out from a point, or from the drum. */
export function ripple(tone: Tone = field.tone, x = field.x * window.innerWidth, y = field.y * window.innerHeight) {
  field.ripples.push({ x, y, born: performance.now(), tone });
  if (field.ripples.length > 6) field.ripples.shift();
}

export const hear = (level: number) => void (field.energy = Math.max(field.energy, Math.min(1, level)));

const listeners = new Set<() => void>();
export const fieldOn = () => localStorage.getItem(KEY) !== "off";
export function setField(on: boolean) {
  localStorage.setItem(KEY, on ? "on" : "off");
  listeners.forEach((fn) => fn());
}
export function onFieldChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
