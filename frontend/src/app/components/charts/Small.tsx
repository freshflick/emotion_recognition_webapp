import { useMemo } from "react";
import { Link } from "react-router";
import { day, EMOTION_NAME, nameOf, plural } from "../../lib/format";
import { FEELINGS, type Judged } from "../../lib/insight";
import type { SessionMix } from "../../lib/patterns";
import type { TermInsight } from "../../lib/terms";
import { ENOUGH, type Tuning } from "../../lib/tune";
import type { Emotion } from "../../utils/emotionEngine";
import { useWidth } from "./useWidth";

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** How often a word carries a feeling, next to how often anything does. */
export function Topics({ words }: { words: TermInsight[] }) {
  return (
    <div className="topics">
      <ul>
        {words.map((w) => (
          <li key={`${w.term}-${w.emotion}`} style={{ "--tone": `var(--${w.emotion})`, "--from": w.usual, "--to": w.share } as React.CSSProperties}>
            <Link viewTransition to={`/find?q=${encodeURIComponent(w.term)}`}>
              <span className="topic-name">{w.term}<small>{plural(w.count, "line")}</small></span>
              <span className="topic-track" aria-hidden="true"><i className="gap" /><i className="was" /><i className="is" /></span>
              <span className="topic-says"><b>{pct(w.share)}</b> {w.emotion}<small>usually {pct(w.usual)}</small></span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="keys"><span><i className="was" /> All lines</span><span><i className="is" /> Lines with that word</span></p>
    </div>
  );
}

/** One line per feeling, sharing a scale, so a rise in one reads against the others. */
export function Trend({ rows }: { rows: SessionMix[] }) {
  const top = Math.max(0.2, Math.ceil(Math.max(...rows.flatMap((r) => FEELINGS.map((e) => r.mix[e]))) * 10) / 10);
  return <div className="trend">{FEELINGS.map((e) => <TrendLine key={e} emotion={e} rows={rows} top={top} />)}</div>;
}

function TrendLine({ emotion, rows, top }: { emotion: Emotion; rows: SessionMix[]; top: number }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const H = 110;
  const x = (i: number) => 6 + (i / (rows.length - 1)) * (W - 12);
  const y = (n: number) => H - 8 - (n / top) * (H - 18);
  const values = rows.map((r) => r.mix[emotion]);
  const usual = values.reduce((a, b) => a + b, 0) / values.length;
  return (
    <figure style={{ "--tone": `var(--${emotion})` } as React.CSSProperties}>
      <figcaption><i className="dot" style={{ background: "var(--tone)" }} />{EMOTION_NAME[emotion]}<b>{pct(values.at(-1)!)}</b><small>latest, average {pct(usual)}</small></figcaption>
      <div ref={ref} style={{ height: H }}>
        {W > 0 && (
          <svg width={W} height={H} role="img" aria-label={`${EMOTION_NAME[emotion]} by recording: ${values.map(pct).join(", ")}`}>
            <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="axis" />
            <line x1={0} x2={W} y1={y(usual)} y2={y(usual)} className="usual" />
            <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} className="trend-line" />
            {values.map((v, i) => (
              <g key={rows[i].session.id} className="trend-point">
                <circle cx={x(i)} cy={y(v)} r={14} fill="transparent" />
                <circle cx={x(i)} cy={y(v)} r={4} className="trend-dot" />
                <title>{`${pct(v)} ${emotion}, ${nameOf(rows[i].session)}, ${day(rows[i].session.timestamp)}`}</title>
              </g>
            ))}
          </svg>
        )}
      </div>
      <p><span>{day(rows[0].session.timestamp)}</span><span>{day(rows.at(-1)!.session.timestamp)}</span></p>
    </figure>
  );
}

const STEP = 0.05;

/** Each answer is a dot: how sure the model was, and whether you agreed. */
export function Trust({ answers, tuning, learning }: { answers: Judged[]; tuning: Tuning; learning: boolean }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const right = answers.filter((a) => a.right).length;
  const columns = useMemo(() => {
    const by = new Map<number, { yes: Judged[]; no: Judged[] }>();
    for (const a of answers) {
      const at = Math.min(19, Math.floor(a.confidence / STEP));
      if (!by.has(at)) by.set(at, { yes: [], no: [] });
      by.get(at)![a.right ? "yes" : "no"].push(a);
    }
    return by;
  }, [answers]);
  const most = (k: "yes" | "no") => Math.max(1, ...[...columns.values()].map((c) => c[k].length));
  const size = Math.min(14, W / 22, 150 / (most("yes") + most("no")));
  const up = most("yes") * size;
  const H = up + most("no") * size + 14;
  const short = ENOUGH - tuning.answers;

  if (!answers.length) {
    return (
      <div className="trust">
        <p className="trust-says">Nobody knows yet. Say yes or no to a few moments and this shows how often the model hears what you hear.</p>
        <Pips done={0} />
        <Link viewTransition to="/" className="btn">Answer a moment</Link>
      </div>
    );
  }
  return (
    <div className="trust">
      <p className="trust-says">You agreed with <b>{right} of {answers.length}</b> {answers.length === 1 ? "line" : "lines"} you checked.</p>
      <div ref={ref} style={{ height: H }}>
        {W > 0 && (
          <svg width={W} height={H} role="img" aria-label={`${right} agreed and ${answers.length - right} not, by how sure the model was`}>
            <line x1={0} x2={W} y1={up + 7} y2={up + 7} className="axis" />
            {[...columns].flatMap(([at, c]) => (["yes", "no"] as const).flatMap((k) => c[k].map((a, i) => (
              <circle key={`${at}${k}${i}`} cx={((at + 0.5) / 20) * W} cy={k === "yes" ? up + 2 - (i + 0.5) * size : up + 12 + (i + 0.5) * size} r={Math.max(1.5, size / 2 - 1)} className={k === "yes" ? "dot-yes" : "dot-no"}>
                <title>{`${pct(a.confidence)} sure, ${k === "yes" ? "you agreed" : a.mark.heard ? `you heard ${a.mark.heard}` : "you disagreed"}: “${a.line.transcript ?? ""}”`}</title>
              </circle>
            ))))}
          </svg>
        )}
      </div>
      <p className="trust-axis"><span>Model unsure</span><span>Model certain</span></p>
      <p className="keys"><span><i className="yes" /> You agreed</span><span><i className="no" /> You didn’t</span></p>
      {!learning ? <p className="mute small">Learning from your answers is off in Settings.</p>
        : short > 0 ? <><Pips done={tuning.answers} /><p className="mute small">Say what you hear on {short} more, and readings can start adjusting to you.</p></>
        : tuning.bias ? <p className="mute small">Adjusting to your answers gets {tuning.after - tuning.before} more of them right, checked on ones it hadn’t seen, so new recordings use it.</p>
        : <p className="mute small">Adjusting to your answers doesn’t clearly help yet, so readings are left as they are.</p>}
    </div>
  );
}

function Pips({ done }: { done: number }) {
  return <p className="pips" role="img" aria-label={`${done} of ${ENOUGH} answers`}>{Array.from({ length: ENOUGH }, (_, i) => <i key={i} className={i < done ? "is-done" : undefined} />)}</p>;
}
