import { useMemo, useState } from "react";
import { Link } from "react-router";
import { clock, day, EMOTION_NAME, EMOTIONS, nameOf, plural, spoken } from "../lib/format";
import { judged, kindsInWords, overview, streams } from "../lib/insight";
import { mixes } from "../lib/patterns";
import { allLines, tellingWords } from "../lib/terms";
import { learningOn, measureTuning, useSessionStore } from "../utils/emotionEngine";
import { Flow } from "./charts/Flow";
import { Ridges } from "./charts/Ridge";
import { Topics, Trend, Trust } from "./charts/Small";
import { MixKey } from "./Find";
import { Scribe } from "./Scribe";
import { SessionLoadingIndicator } from "./SessionLoadingIndicator";
import { Fold } from "./Swap";

const RANGES = [
  { days: 7, label: "Week" },
  { days: 30, label: "Month" },
  { days: 90, label: "Quarter" },
  { days: 365, label: "Year" },
];
const HILLS = 8;
/** Fewer than this is a couple of points, not a direction. */
const FOR_A_TREND = 4;
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** What holds across recordings. Every chart answers the question above it. */
export function Analytics() {
  const all = useSessionStore();
  const [days, setDays] = useState(30);
  const [every, setEvery] = useState(false);
  const [table, setTable] = useState(false);

  const sessions = useMemo(() => all.filter((s) => s.timestamp >= Date.now() - days * 86_400_000), [all, days]);
  const view = useMemo(() => {
    const read = sessions.filter((s) => s.emotionData.length).sort((a, b) => b.timestamp - a.timestamp);
    return { read, ...overview(sessions), streams: streams(sessions), words: tellingWords(allLines(sessions), 6), rows: mixes(sessions), answers: judged(sessions) };
  }, [sessions]);
  const tuning = useMemo(measureTuning, [all]);
  const hills = every ? view.read : view.read.slice(0, HILLS);

  return (
    <>
      <header className="patterns-top">
        <h1><Scribe ink={["happy", "angry"]}>Patterns</Scribe></h1>
        <div className="ask" role="group" aria-label="Period">
          {RANGES.map((r) => <button key={r.days} type="button" className="chip" aria-pressed={days === r.days} onClick={() => setDays(r.days)}>{r.label}</button>)}
        </div>
      </header>

      <SessionLoadingIndicator>
        {!view.read.length ? (
          <div className="empty">
            <h2>Nothing in this period</h2>
            <p>{all.length ? "Choose a longer period to see your earlier recordings." : "Patterns appear once you have a recording or two."}</p>
            {!all.length && <Link viewTransition className="btn" to="/upload">Add a recording</Link>}
          </div>
        ) : (
          <>
            <section className="finding">
              <p className="finding-lead">
                {view.moments.length
                  ? <><b>{spoken(view.listen)}</b> worth hearing, out of {spoken(view.duration)}.</>
                  : <>Nothing stood out in {spoken(view.duration)}.</>}
              </p>
              {view.moments.length > 0 && <p className="mute">{plural(view.moments.length, "moment")} in {plural(sessions.length, "recording")}: {kindsInWords(view.kinds)}.</p>}
            </section>

            <section className="figure">
              <div className="head"><h2>Where does feeling rise?</h2><MixKey /></div>
              <p className="mute">The higher the line, the further from neutral. Dots are moments. Click anywhere to go there.</p>
              <Ridges sessions={hills} />
              {view.read.length > HILLS && <button type="button" className="quiet" onClick={() => setEvery((v) => !v)}>{every ? "Show fewer" : `Show all ${view.read.length} recordings`}</button>}
            </section>

            {view.rows.length >= FOR_A_TREND && (
              <section className="figure">
                <h2>Is it changing?</h2>
                <p className="mute">Share of lines with each feeling, one point per recording, oldest first. The dashed line is the average.</p>
                <Trend rows={view.rows} />
              </section>
            )}

            {view.streams.length > 0 && (
              <section className="figure">
                <h2>When do words and voice part ways?</h2>
                <p className="mute">Each thread is a group of lines, as thick as there are many. Colour marks the ones that disagree.</p>
                <Flow streams={view.streams} />
              </section>
            )}

            <div className={`figure-pair ${view.words.length ? "" : "is-one"}`}>
              {view.words.length > 0 && (
                <section className="figure">
                  <h2>Which topics carry feeling?</h2>
                  <p className="mute">Words used three times or more, compared with every other line.</p>
                  <Topics words={view.words} />
                </section>
              )}
              <section className="figure">
                <h2>How far can you trust it?</h2>
                <Trust answers={view.answers} tuning={tuning} learning={learningOn()} />
              </section>
            </div>

            <section className="figure is-plain">
              <button type="button" className="chip" aria-expanded={table} onClick={() => setTable((v) => !v)}>{table ? "Hide the numbers" : "See the numbers"}</button>
              <Fold open={table}>
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>Recording</th><th>Date</th>{EMOTIONS.map((e) => <th key={e} className="n">{EMOTION_NAME[e]}</th>)}<th className="n">Length</th></tr></thead>
                    <tbody>
                      {[...view.rows].reverse().map(({ session, mix }) => (
                        <tr key={session.id}><td><Link viewTransition to={`/r/${session.id}`}>{nameOf(session)}</Link></td><td>{day(session.timestamp)}</td>{EMOTIONS.map((e) => <td key={e} className="n">{pct(mix[e])}</td>)}<td className="n">{clock(session.duration)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Fold>
            </section>
          </>
        )}
      </SessionLoadingIndicator>
    </>
  );
}
