import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Emotion } from "../utils/emotionEngine";

type Ink = Emotion | "pen";

const SHAPES = {
  /** Quiet, then a tremor. For the word a sentence is really about. */
  tremor: "M2 14C30 13 52 15 78 14S118 13 132 14l7-7 9 13 10-17 11 20 11-21 10 18 9-11 7 6C222 13 262 15 298 13",
  /** One unhurried stroke. */
  stroke: "M2 15C60 9 118 8 170 10S262 16 298 11",
  /** Straight through, for something that isn't so. */
  strike: "M2 13C70 11 150 15 214 12S280 12 298 13",
};

/**
 * Marks a few words the way the pen would. It draws itself the first time it is
 * seen, in the colour of an emotion or running through several.
 */
export function Scribe({ children, ink = "pen", shape = "stroke", delay = 0 }: {
  children: ReactNode;
  ink?: Ink | Ink[];
  shape?: keyof typeof SHAPES;
  delay?: number;
}) {
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  const inks = Array.isArray(ink) ? ink : [ink];

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setSeen(true);
      io.disconnect();
    }, { rootMargin: "0px 0px -14% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <span ref={ref} className={`scribe scribe-${shape} ${seen ? "is-drawn" : ""}`} style={{ "--tone": `var(--${inks[0]})`, "--delay": `${delay}s` } as React.CSSProperties}>
      {children}
      <svg viewBox="0 0 300 26" preserveAspectRatio="none" aria-hidden="true">
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="300" y1="0" y2="0">
          {inks.map((c, i) => <stop key={i} offset={inks.length > 1 ? i / (inks.length - 1) : 0} style={{ stopColor: `var(--${c})` }} />)}
        </linearGradient>
        <path d={SHAPES[shape]} stroke={`url(#${id})`} />
      </svg>
    </span>
  );
}
