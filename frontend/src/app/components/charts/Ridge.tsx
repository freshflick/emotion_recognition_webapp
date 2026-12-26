import { useId, useMemo, useState, type PointerEvent } from "react";
import { Link, useNavigate } from "react-router";
import { clock, day, EMOTION_NAME, nameOf } from "../../lib/format";
import { curveOf, FEELINGS, type Bin } from "../../lib/insight";
import { findMoments } from "../../lib/moments";
import type { Session } from "../../utils/emotionEngine";
import { useWidth } from "./useWidth";

/** A soft line through every step. */
function pathOf(curve: Bin[], W: number, base: number, tall: number): string {
  const at = (i: number) => [(i / (curve.length - 1)) * W, base - curve[i].height * tall] as const;
  let d = `M${at(0).join(" ")}`;
  for (let i = 1; i < curve.length; i++) {
    const [x0, y0] = at(i - 1);
    const [x, y] = at(i);
    d += `Q${x0} ${y0} ${(x0 + x) / 2} ${(y0 + y) / 2}`;
  }
  return `${d}L${at(curve.length - 1).join(" ")}`;
}

/**
 * One recording from start to end. Height is distance from neutral, colour is
 * the strongest feeling, and dots are its moments.
 */
export function Ridge({ session, height, quiet = false }: { session: Session; height: number; quiet?: boolean }) {
  const id = useId();
  const navigate = useNavigate();
  const [ref, W] = useWidth<HTMLDivElement>();
  const curve = useMemo(() => curveOf(session), [session]);
  const moments = useMemo(() => findMoments(session), [session]);
  const [over, setOver] = useState<number | null>(null);
  const length = Math.max(1, session.duration);
  const base = height - 3;
  const tall = height - (quiet ? 6 : 14);
  const bin = over === null ? null : curve[over];
  const yAt = (time: number) => base - (curve[Math.round((time / length) * (curve.length - 1))]?.height ?? 0) * tall;

  const spoken = useMemo(() => {
    if (!bin) return null;
    return session.emotionData.reduce((a, b) => (Math.abs(b.timestamp - bin.time) < Math.abs(a.timestamp - bin.time) && b.timestamp <= bin.time + 1 ? b : a), session.emotionData[0]);
  }, [bin, session]);

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setOver(Math.max(0, Math.min(curve.length - 1, Math.round(((e.clientX - box.left) / box.width) * (curve.length - 1)))));
  };
  const line = W && curve.length ? pathOf(curve, W, base, tall) : "";

  return (
    <div className={`ridge ${quiet ? "is-quiet" : ""}`} ref={ref} style={{ height }}>
      {line && (
        <svg
          width={W} height={height} role="img"
          aria-label={`${nameOf(session)}, ${moments.length} moments${moments.length ? ` at ${moments.map((m) => clock(m.start)).join(", ")}` : ""}`}
          onPointerMove={quiet ? undefined : move} onPointerLeave={() => setOver(null)}
          onClick={quiet || !bin ? undefined : () => navigate(`/r/${session.id}?t=${Math.round(bin.time)}`, { viewTransition: true })}
        >
          <defs>
            <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} x2={W} y1={0} y2={0}>
              {curve.map((b, i) => <stop key={i} offset={i / (curve.length - 1)} style={{ stopColor: b.height < 0.3 ? "var(--neutral)" : `var(--${b.tone})` }} />)}
            </linearGradient>
          </defs>
          <line x1={0} x2={W} y1={base} y2={base} className="axis" />
          <path d={`${line}L${W} ${base}L0 ${base}Z`} fill={`url(#${id})`} className="ridge-fill" />
          <path d={line} stroke={`url(#${id})`} className="ridge-line" />
          {!quiet && moments.map((m) => <circle key={m.id} cx={(m.start / length) * W} cy={yAt(m.start)} r={5} className="ridge-dot" style={{ fill: `var(--${m.emotion})` }} />)}
          {bin && <line x1={(bin.time / length) * W} x2={(bin.time / length) * W} y1={0} y2={base} className="cross" />}
        </svg>
      )}
      {bin && spoken && (
        <div className="tip" style={{ left: `${Math.max(16, Math.min(84, (bin.time / length) * 100))}%` }}>
          <b>{clock(bin.time)}</b>
          <ul>{FEELINGS.map((e) => <li key={e}><i style={{ background: `var(--${e})` }} /><b>{Math.round(bin.mix[e] * 100)}%</b> {EMOTION_NAME[e]}</li>)}</ul>
          {spoken.transcript && <q>{spoken.transcript}</q>}
        </div>
      )}
      {/* Keyboard and screen readers reach every moment without the pointer. */}
      {!quiet && moments.map((m) => (
        <Link viewTransition key={m.id} to={`/r/${session.id}?t=${m.start}`} className="ridge-link" style={{ left: `${(m.start / length) * 100}%`, top: yAt(m.start) }} aria-label={`${clock(m.start)}, ${m.quote}`} />
      ))}
    </div>
  );
}

/** Recordings stacked like hills, all stretched to the same width. */
export function Ridges({ sessions }: { sessions: Session[] }) {
  const height = sessions.length === 1 ? 170 : sessions.length < 4 ? 104 : 78;
  return (
    <div className="ridges">
      <ul>
        {sessions.map((s) => (
          <li key={s.id}>
            <Link viewTransition to={`/r/${s.id}`} className="ridge-name"><b>{nameOf(s)}</b><small>{day(s.timestamp)}</small></Link>
            <Ridge session={s} height={height} />
            <span className="ridge-len">{clock(s.duration)}</span>
          </li>
        ))}
      </ul>
      <div className="ridge-axis" aria-hidden="true"><span>Start</span><span>Halfway</span><span>End</span></div>
    </div>
  );
}
