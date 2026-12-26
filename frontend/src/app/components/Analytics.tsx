import { useMemo, useState } from "react";
import { Link } from "react-router";
import { clock, day, EMOTION_NAME, EMOTIONS, nameOf, plural, spoken } from "../lib/format";
import { findMoments, KIND_NAME, lengthOf, type MomentKind } from "../lib/moments";
import { agreement, mixes } from "../lib/patterns";
import { allLines, mixOf } from "../lib/terms";
import { useSessionStore } from "../utils/emotionEngine";
import { MixBar, MixKey } from "./Find";
import { SessionLoadingIndicator } from "./SessionLoadingIndicator";
import { Scribe } from "./Scribe";

const RANGES = [
  { days: 7, label: "Week" },
  { days: 30, label: "Month" },
  { days: 90, label: "Quarter" },
  { days: 365, label: "Year" },
];
const SHOWN = 14;
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** What holds across recordings, once there are a few of them. */
export function Analytics() {
  const all = useSessionStore();
  const [days, setDays] = useState(30);
  const [asTable, setAsTable] = useState(false);

  const sessions = useMemo(() => all.filter((s) => s.timestamp >= Date.now() - days * 86_400_000), [all, days]);
  const view = useMemo(() => {
    const moments = sessions.flatMap((s) => findMoments(s));
    const kinds = new Map<MomentKind, number>();
    for (const m of moments) kinds.set(m.kind, (kinds.get(m.kind) ?? 0) + 1);
    const lines = allLines(sessions);
    return {
      moments,
      kinds: [...kinds].sort((a, b) => b[1] - a[1]),
      lines,
      mix: mixOf(lines),
      duration: sessions.reduce((sum, s) => sum + s.duration, 0),
      checked: agreement(sessions),
      confidence: lines.length ? lines.reduce((sum, l) => sum + l.line.confidence, 0) / lines.length : 0,
      rows: mixes(sessions).slice(-SHOWN).reverse(),
    };
  }, [sessions]);
  const most = Math.max(1, ...view.kinds.map(([, n]) => n));

  return (
    <>
      <header className="head-block">
        <h1><Scribe ink={["happy", "angry"]}>Patterns</Scribe></h1>
        <div className="ask" role="group" aria-label="Period">
          {RANGES.map((r) => <button key={r.days} type="button" className="chip" aria-pressed={days === r.days} onClick={() => setDays(r.days)}>{r.label}</button>)}
        </div>
      </header>

      <SessionLoadingIndicator>
        {!view.lines.length ? (
          <div className="empty">
            <h2>Nothing in this period</h2>
            <p>{all.length ? "Choose a longer period to see your earlier recordings." : "Patterns appear once you have a recording or two."}</p>
            {!all.length && <Link className="btn" to="/upload">Add a recording</Link>}
          </div>
        ) : (
          <>
            <dl className="stats">
              <div className="is-lead"><dt>Worth replaying</dt><dd>{spoken(lengthOf(view.moments))}</dd><small>out of {spoken(view.duration)} in {plural(sessions.length, "recording")}</small></div>
              <div><dt>Moments</dt><dd>{view.moments.length}</dd></div>
              <div><dt>You agreed</dt><dd>{view.checked.total ? pct(view.checked.agreed / view.checked.total) : "Not yet"}</dd><small>{view.checked.total ? `${view.checked.agreed} of ${plural(view.checked.total, "line")} you checked` : "Say yes or no on a few moments"}</small></div>
              <div><dt>Model confidence</dt><dd>{pct(view.confidence)}</dd><small>How sure it was, not how right</small></div>
            </dl>

            <section className="chart">
              <div className="head"><h2>How everything sounded</h2><MixKey /></div>
              <MixBar mix={view.mix} label="Every line in this period" />
            </section>

            <section className="chart">
              <h2>Why lines were marked</h2>
              {view.kinds.length ? (
                <ul className="bars">
                  {view.kinds.map(([kind, n]) => (
                    <li key={kind}><span>{KIND_NAME[kind]}</span><span className="bar-track"><i style={{ width: `${(n / most) * 100}%` }} /><b>{n}</b></span></li>
                  ))}
                </ul>
              ) : <p className="mute">Nothing stood out in this period.</p>}
            </section>

            <section className="chart">
              <div className="head">
                <h2>One recording at a time</h2>
                <button type="button" className="chip" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>Show as a table</button>
              </div>
              {asTable ? (
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>Recording</th><th>Date</th>{EMOTIONS.map((e) => <th key={e} className="n">{EMOTION_NAME[e]}</th>)}<th className="n">Length</th></tr></thead>
                    <tbody>
                      {view.rows.map(({ session, mix }) => (
                        <tr key={session.id}><td><Link to={`/r/${session.id}`}>{nameOf(session)}</Link></td><td>{day(session.timestamp)}</td>{EMOTIONS.map((e) => <td key={e} className="n">{pct(mix[e])}</td>)}<td className="n">{clock(session.duration)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <ul className="mixes">
                  {view.rows.map(({ session, mix }) => (
                    <li key={session.id}><Link to={`/r/${session.id}`}><span>{nameOf(session)}<small>{day(session.timestamp)}</small></span><MixBar mix={mix} label={nameOf(session)} /></Link></li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </SessionLoadingIndicator>
    </>
  );
}
