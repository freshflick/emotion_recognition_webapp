import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { gsap } from "gsap";
import { Mic, Upload } from "lucide-react";
import { useSessions } from "../contexts/SessionsContext";
import { clock, day, nameOf, plural, spoken } from "../lib/format";
import { findMoments, KIND_NAME } from "../lib/moments";
import { SAMPLE } from "../lib/sample";
import { buildTrace } from "../lib/trace";
import { useSessionStore, type Session } from "../utils/emotionEngine";
import { Drum } from "./Drum";
import { reducedMotion } from "../lib/motion";
import { LoadingPanel } from "./LoadingPanel";
import { Queue } from "./Queue";
import { Scribe } from "./Scribe";
import { SessionLoadingIndicator } from "./SessionLoadingIndicator";
import { SessionPagination } from "./SessionPagination";
import { Strip } from "./Strip";

const PAGE_SIZE = 12;

function useReading(session: Session) {
  return useMemo(() => ({ moments: findMoments(session), trace: buildTrace(session) }), [session]);
}

function Row({ session }: { session: Session }) {
  const moments = useMemo(() => findMoments(session), [session]);
  const checked = Object.values(session.marks ?? {}).filter((m) => m.verdict || m.note).length;
  return (
    <li>
      <Link viewTransition to={`/r/${session.id}`} className="row">
        <span className="row-name">
          <b>{nameOf(session)}</b>
          <small>
            {moments[0] ? KIND_NAME[moments[0].kind] : "Nothing stood out"}
            {moments[0] && <> at {clock(moments[0].start)}</>}
            {checked > 0 && <>, {plural(checked, "line")} checked</>}
          </small>
        </span>
        <Strip session={session} moments={moments} />
        <span className="row-count">{plural(moments.length, "moment")}</span>
        <span className="row-time">{clock(session.duration)}</span>
        <span className="row-day">{day(session.timestamp)}</span>
      </Link>
    </li>
  );
}

export function Library() {
  const sessions = useSessionStore();
  const { isLoadingSessions } = useSessions();
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(sessions.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const shown = sessions.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const list = useRef<HTMLUListElement>(null);
  const ready = sessions.length > 0;
  useEffect(() => {
    if (!ready || !list.current || reducedMotion()) return;
    const t = gsap.from(list.current.children, { y: 14, opacity: 0, duration: 0.5, stagger: 0.035, ease: "power2.out", clearProps: "all" });
    return () => void t.revert();
  }, [ready, current]);

  if (isLoadingSessions && !sessions.length) return <LoadingPanel title="Loading your recordings" />;

  if (!sessions.length) {
    return (
      <SessionLoadingIndicator>
        <section className="stage">
          <SampleDrum />
          <div className="stage-text">
            <h1>Nothing to <Scribe shape="tremor" ink={["sad", "happy", "angry"]}>hear yet</Scribe></h1>
            <p>Add an interview, a call or a meeting. You’ll get back the few lines worth hearing again, and why.</p>
            <div className="actions">
              <Link viewTransition className="btn btn-ink" to="/upload"><Upload size={16} aria-hidden="true" /> Add a file</Link>
              <Link viewTransition className="btn" to="/live"><Mic size={16} aria-hidden="true" /> Record now</Link>
            </div>
            <p className="mute">Or look around the <Link viewTransition className="ln" to="/sample">sample interview</Link> first.</p>
          </div>
        </section>
      </SessionLoadingIndicator>
    );
  }

  return (
    <>
      <Queue sessions={sessions} />
      <section>
        <div className="head">
          <h2>Recordings</h2>
          <p className="mute">{plural(sessions.length, "recording")}, {spoken(sessions.reduce((sum, s) => sum + s.duration, 0))} in all</p>
        </div>
        <ul className="rows" ref={list}>
          {shown.map((s) => <Row key={s.id} session={s} />)}
        </ul>
        <SessionPagination page={current} pageSize={PAGE_SIZE} totalItems={sessions.length} onPageChange={setPage} />
      </section>
    </>
  );
}

export function SampleDrum() {
  const { moments, trace } = useReading(SAMPLE);
  const timeRef = useRef(70);
  const navigate = useNavigate();
  return <div className="lit-room"><Drum trace={trace} moments={moments} timeRef={timeRef} idle onPick={(m) => navigate(`/sample?t=${m.start}`, { viewTransition: true })} /></div>;
}
