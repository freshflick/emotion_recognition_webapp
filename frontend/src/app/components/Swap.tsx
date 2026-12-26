import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { gsap } from "gsap";
import { reducedMotion } from "../lib/motion";

/**
 * Trades one piece of interface for another: the old one leaves, the space
 * between them resizes, and the new one arrives. Changes inside the same `id`
 * show up straight away.
 */
export function Swap({ id, children, className, inline = false }: { id: string; children: ReactNode; className?: string; inline?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState({ id, children });
  const waiting = useRef({ id, children });
  waiting.current = { id, children };
  const leaving = id !== shown.id;
  const height = useRef<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!leaving || !el) return;
    const swap = () => {
      height.current = el.offsetHeight;
      setShown(waiting.current);
    };
    if (reducedMotion() || document.hidden) return swap();
    const out = gsap.to(el, { opacity: 0, y: -7, duration: 0.15, ease: "power1.in", onComplete: swap });
    return () => void out.kill();
  }, [leaving, id]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || height.current === null) return;
    const from = height.current;
    height.current = null;
    if (reducedMotion()) return void gsap.set(el, { clearProps: "all" });
    gsap.killTweensOf(el);
    gsap.set(el, { height: "auto" });
    const to = el.offsetHeight;
    gsap.timeline({ defaults: { ease: "power3.out" }, onComplete: () => void gsap.set(el, { clearProps: "all" }) })
      .fromTo(el, { height: from }, { height: to, duration: inline ? 0.01 : 0.42 }, 0)
      .fromTo(el, { opacity: 0, y: 9 }, { opacity: 1, y: 0, duration: 0.4 }, 0.03);
  }, [shown.id, inline]);

  return <div ref={box} className={className}>{leaving ? shown.children : children}</div>;
}

/** Opens and closes to the height of what's inside, and can't be tabbed into while shut. */
export function Fold({ open, children, className = "", id }: { open: boolean; children: ReactNode; className?: string; id?: string }) {
  return <div className={`fold ${open ? "is-open" : ""} ${className}`} id={id} aria-hidden={!open}><div>{children}</div></div>;
}
