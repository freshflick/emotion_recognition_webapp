import { useLayoutEffect, useMemo, useRef } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { gsap } from "gsap";
import { Mic, Search, Upload } from "lucide-react";
import { useAnalysis } from "../contexts/AnalysisContext";
import { clock, nameOf } from "../lib/format";
import { findMoments } from "../lib/moments";
import { reducedMotion, useSettle } from "../lib/motion";
import { waiting } from "../lib/queue";
import { useSessionStore, type Session } from "../utils/emotionEngine";
import { Account } from "./Account";
import { Roll } from "./Roll";
import { Strip } from "./Strip";

const PLACES = [
  { to: "/", label: "Home" },
  { to: "/find", label: "Find" },
  { to: "/analytics", label: "Patterns" },
  { to: "/reports", label: "Reports" },
];
const ON_TAPE = 12;

/**
 * Everything one click away, in a single row. The space between the pages and
 * the buttons holds the tape: your recordings, joined end to end, newest first.
 */
export function Bar({ onSearch }: { onSearch: () => void }) {
  const { pathname } = useLocation();
  const sessions = useSessionStore();
  const left = useMemo(() => waiting(sessions).length, [sessions]);
  const nav = useRef<HTMLElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  // One pen line that slides to wherever you are.
  useLayoutEffect(() => {
    const el = nav.current;
    const mark = line.current;
    if (!el || !mark) return;
    const settle = (animate: boolean) => {
      const on = el.querySelector<HTMLElement>("a.active");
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

  return (
    <header className="deck">
      <Link viewTransition to="/" className="word" aria-label="Emphona home">Emphona</Link>
      <nav className="deck-nav" aria-label="Main" ref={nav}>
        <span className="deck-mark" ref={line} aria-hidden="true" />
        {PLACES.map(({ to, label }) => (
          <NavLink viewTransition key={to} to={to} end={to === "/"}>{label}{to === "/" && left > 0 && <em aria-label={`${left} to hear`}><Roll value={left} /></em>}</NavLink>
        ))}
      </nav>
      <Tape sessions={sessions} pathname={pathname} />
      <div className="deck-does">
        <button type="button" className="icon-btn" onClick={onSearch} aria-label="Search" title={`Search (${/Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K"})`}><Search size={18} aria-hidden="true" /></button>
        <NavLink viewTransition to="/live" className="btn"><Mic size={16} aria-hidden="true" /> Record</NavLink>
        <NavLink viewTransition to="/upload" className="btn btn-ink"><Upload size={16} aria-hidden="true" /> Add a file</NavLink>
        <Account inBar />
      </div>
    </header>
  );
}

function Tape({ sessions, pathname }: { sessions: Session[]; pathname: string }) {
  const { job } = useAnalysis();
  const shown = useMemo(() => sessions.slice(0, ON_TAPE), [sessions]);
  const list = useRef<HTMLUListElement>(null);
  useSettle(list, shown.map((s) => s.id).join());

  // Keep the open recording in view when there are more than fit.
  useLayoutEffect(() => {
    const el = list.current;
    const on = el?.querySelector<HTMLElement>("a.active");
    if (el && on) el.scrollTo({ left: on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [pathname, shown]);

  const progress = job ? (job.windows ? job.done / job.windows : 0.02) : null;
  return (
    <ul className="tape" ref={list} aria-label="Recent recordings">
      {job && progress !== null && (
        <li data-key="job">
          <NavLink viewTransition to="/upload" className="tape-job" style={{ "--p": progress } as React.CSSProperties}>
            <i aria-hidden="true" />
            <span>{job.windows ? `Listening, ${clock(job.until)} of ${clock(job.draft.duration)}` : "Getting ready"}</span>
          </NavLink>
        </li>
      )}
      {shown.map((s) => <Piece key={s.id} session={s} />)}
    </ul>
  );
}

function Piece({ session }: { session: Session }) {
  const moments = useMemo(() => findMoments(session), [session]);
  const name = nameOf(session);
  return (
    <li data-key={session.id}>
      <NavLink viewTransition to={`/r/${session.id}`} title={`${name}, ${clock(session.duration)}`}>
        <Strip session={session} moments={moments} />
        <span>{name}</span>
      </NavLink>
    </li>
  );
}
