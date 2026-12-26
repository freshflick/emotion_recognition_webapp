import { useLayoutEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router";
import { gsap } from "gsap";
import { House, Mic, Plus, Search, TextSearch } from "lucide-react";
import { useAnalysis } from "../contexts/AnalysisContext";
import { Account } from "./Account";
import { reducedMotion } from "../lib/motion";

const PLACES = [
  { to: "/", label: "Home", icon: House },
  { to: "/find", label: "Find", icon: TextSearch },
  { to: "/upload", label: "Add", icon: Plus },
  { to: "/live", label: "Record", icon: Mic },
];

/** The bar, for screens too narrow to hold one. */
export function Dock({ onSearch }: { onSearch: () => void }) {
  const { pathname } = useLocation();
  const { job } = useAnalysis();
  const bar = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  // One highlight that slides between places, so it's clear where you went.
  useLayoutEffect(() => {
    const el = bar.current;
    const mark = pill.current;
    if (!el || !mark) return;
    const settle = (animate: boolean) => {
      const on = el.querySelector<HTMLElement>(".dock-item.is-on");
      if (!on) return void gsap.to(mark, { autoAlpha: 0, duration: 0.2 });
      const to = { x: on.offsetLeft, width: on.offsetWidth, autoAlpha: 1 };
      if (animate && placed.current && !reducedMotion()) gsap.to(mark, { ...to, duration: 0.5, ease: "power3.out", overwrite: true });
      else gsap.set(mark, to);
      placed.current = true;
    };
    settle(true);
    const ro = new ResizeObserver(() => settle(false));
    ro.observe(el);
    return () => ro.disconnect();
  }, [pathname]);

  const progress = job ? (job.windows ? job.done / job.windows : 0.02) : null;
  return (
    <nav className="dock" aria-label="Main" ref={bar}>
      <span className="dock-pill" ref={pill} aria-hidden="true" />
      {PLACES.map(({ to, label, icon: Icon }) => {
        const on = to === "/" ? pathname === "/" || pathname.startsWith("/r/") : pathname.startsWith(to);
        const busy = to === "/upload" && progress !== null;
        const text = busy ? `${Math.round(progress * 100)}%` : label;
        return (
          <NavLink viewTransition key={to} to={to} className={`dock-item ${on ? "is-on" : ""}`} aria-current={on ? "page" : undefined}>
            {busy ? <span className="ring" style={{ "--p": progress } as React.CSSProperties} /> : <Icon size={19} strokeWidth={1.75} aria-hidden="true" />}
            <span>{text}</span>
          </NavLink>
        );
      })}
      <button type="button" className="dock-item" onClick={onSearch}><Search size={19} strokeWidth={1.75} aria-hidden="true" /><span>Search</span></button>
      <Account />
    </nav>
  );
}
