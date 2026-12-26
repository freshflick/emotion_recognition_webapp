import { flushSync } from "react-dom";
import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { gsap } from "gsap";

const KEY = "emphona-motion";
const device = window.matchMedia("(prefers-reduced-motion: reduce)");
const listeners = new Set<() => void>();

/** Follow the device unless this person has said otherwise, here, for this app. */
export type MotionChoice = "device" | "full" | "less";
export const motionChoice = (): MotionChoice => (localStorage.getItem(KEY) as MotionChoice | null) ?? "device";
export const deviceWantsLess = () => device.matches;
export const reducedMotion = () => (motionChoice() === "device" ? device.matches : motionChoice() === "less");

const wanted = () => (reducedMotion() ? "less" : "full");
let shown = wanted();
let held = false;

/** The stylesheet reads this, so CSS and scripts always agree. */
function applyMotion() {
  document.documentElement.dataset.motion = wanted();
  if (held) return;
  shown = wanted();
  listeners.forEach((fn) => fn());
}

/** Pages restart when motion is switched. A recording must not, so it waits. */
export function holdMotion(on: boolean) {
  held = on;
  if (!on && shown !== wanted()) applyMotion();
}
device.addEventListener("change", applyMotion);
applyMotion();

export function setMotion(choice: MotionChoice) {
  localStorage.setItem(KEY, choice);
  applyMotion();
}

/** "full" or "less", and re-renders when it changes. */
export function useMotion() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    () => shown,
  );
}

/**
 * Make a change and let the browser blend the two states. Anything that has the
 * same `view-transition-name` before and after travels between its two places.
 */
export function glide(change: () => void) {
  if (!document.startViewTransition || reducedMotion() || document.hidden) return change();
  document.startViewTransition(() => flushSync(change));
}

/**
 * When a list gains, loses or reorders rows, slide the rest to their new places.
 * Rows are matched by `data-key`.
 */
export function useSettle(list: RefObject<HTMLElement | null>, order: string) {
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const before = tops.current;
    const rows = [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement && Boolean(c.dataset.key));
    tops.current = new Map(rows.map((r) => [r.dataset.key!, r.offsetTop]));
    if (!before.size || reducedMotion()) return;
    for (const row of rows) {
      const was = before.get(row.dataset.key!);
      if (was === undefined) gsap.from(row, { opacity: 0, x: 14, duration: 0.4, ease: "power2.out", clearProps: "transform,opacity" });
      else if (was !== row.offsetTop) gsap.from(row, { y: was - row.offsetTop, duration: 0.5, ease: "power3.out", clearProps: "transform" });
    }
  }, [list, order]);
}
