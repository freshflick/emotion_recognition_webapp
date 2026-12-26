import { useMemo, useState } from "react";
import { Link } from "react-router";
import { clock, EMOTION_NAME, EMOTIONS, nameOf, plural } from "../../lib/format";
import type { Stream } from "../../lib/insight";
import type { Emotion } from "../../utils/emotionEngine";
import { Swap } from "../Swap";
import { useWidth } from "./useWidth";

const H = 300;
const GAP = 14;
const NODE = 8;
const SHOWN = 4;
const keyOf = (s: Stream) => `${s.words}-${s.voice}`;

/** Which way each line went: what the words said, and what the voice did. */
export function Flow({ streams }: { streams: Stream[] }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const split = useMemo(() => streams.filter((s) => s.words !== s.voice).sort((a, b) => b.lines.length - a.lines.length), [streams]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const on = streams.find((s) => keyOf(s) === chosen) ?? split[0] ?? null;

  const plot = useMemo(() => {
    const count = (side: "words" | "voice", e: Emotion) => streams.filter((s) => s[side] === e).reduce((n, s) => n + s.lines.length, 0);
    const total = streams.reduce((n, s) => n + s.lines.length, 0);
    const shown = (side: "words" | "voice") => EMOTIONS.filter((e) => count(side, e));
    // One scale for both sides, so a thread keeps its thickness all the way across.
    const unit = (H - GAP * (Math.max(shown("words").length, shown("voice").length) - 1)) / Math.max(1, total);
    const stack = (side: "words" | "voice") => {
      const list = shown(side);
      let y = (H - unit * total - GAP * (list.length - 1)) / 2;
      return list.map((e) => {
        const n = count(side, e);
        const node = { e, n, y, h: n * unit };
        y += node.h + GAP;
        return node;
      });
    };
    const left = stack("words");
    const right = stack("voice");
    const used = { l: new Map(left.map((n) => [n.e, n.y])), r: new Map(right.map((n) => [n.e, n.y])) };
    const threads = EMOTIONS.flatMap((words) => EMOTIONS.flatMap((voice) => {
      const s = streams.find((x) => x.words === words && x.voice === voice);
      if (!s) return [];
      const h = s.lines.length * unit;
      const y0 = used.l.get(words)!;
      used.l.set(words, y0 + h);
      return [{ s, h, y0, y1: 0 }];
    }));
    // Threads arrive in the order they left, so they cross as little as they can.
    for (const t of threads) {
      t.y1 = used.r.get(t.s.voice)!;
      used.r.set(t.s.voice, t.y1 + t.h);
    }
    return { left, right, threads };
  }, [streams]);

  const label = 78;
  const x0 = label + NODE;
  const x1 = W - label - NODE;
  const mid = (x0 + x1) / 2;
  const said = (s: Stream) => (s.words === s.voice ? `${EMOTION_NAME[s.words]} words, and the voice agreed` : `${EMOTION_NAME[s.words]} words, ${s.voice} voice`);

  return (
    <div className="flow">
      <div>
        <div className="flow-heads" aria-hidden="true"><span>What the words said</span><span>What the voice did</span></div>
        <div ref={ref} style={{ height: H }}>
          {W > 0 && (
            <svg width={W} height={H} role="group" aria-label="Lines by what their words and their voice said">
              {/* Agreements first, so the disagreements lie on top. */}
              {[...plot.threads].sort((a, b) => Number(a.s.words !== a.s.voice) - Number(b.s.words !== b.s.voice)).map(({ s, h, y0, y1 }) => {
                const key = keyOf(s);
                const d = `M${x0} ${y0}C${mid} ${y0} ${mid} ${y1} ${x1} ${y1}V${y1 + h}C${mid} ${y1 + h} ${mid} ${y0 + h} ${x0} ${y0 + h}Z`;
                const lit = over ? over === key : on !== null && keyOf(on) === key;
                return (
                  <path
                    key={key} d={d} tabIndex={0} role="button" aria-pressed={on !== null && keyOf(on) === key} aria-label={`${said(s)}, ${plural(s.lines.length, "line")}`}
                    className={`thread ${s.words === s.voice ? "is-same" : ""} ${lit ? "is-lit" : ""}`} style={{ "--tone": `var(--${s.voice})` } as React.CSSProperties}
                    onClick={() => setChosen(key)} onPointerEnter={() => setOver(key)} onPointerLeave={() => setOver(null)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setChosen(key); } }}
                  ><title>{`${said(s)}: ${plural(s.lines.length, "line")}`}</title></path>
                );
              })}
              {plot.left.map((n) => <Node key={n.e} {...n} x={label} text={label - 10} end />)}
              {plot.right.map((n) => <Node key={n.e} {...n} x={x1} text={W - label + 10} />)}
            </svg>
          )}
        </div>
      </div>
      <Swap id={on ? keyOf(on) : "none"} className="flow-side">
        {on ? (
          <>
            <h3 style={{ "--tone": `var(--${on.voice})` } as React.CSSProperties}><span className="under">{said(on)}</span></h3>
            <p className="mute">{split.length ? `${plural(on.lines.length, "line")}${on.lines.length > SHOWN ? ", the clearest first" : ""}. Pick another thread to read its lines.` : "No line’s words and voice disagreed."}</p>
            <ul>
              {on.lines.slice(0, SHOWN).map(({ session, line }) => (
                <li key={`${session.id}-${line.timestamp}`}>
                  <Link viewTransition to={`/r/${session.id}?t=${line.timestamp}`}><q>{line.transcript}</q><small>{nameOf(session)}, {clock(line.timestamp)}</small></Link>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </Swap>
    </div>
  );
}

function Node({ e, n, x, y, h, text, end = false }: { e: Emotion; n: number; x: number; y: number; h: number; text: number; end?: boolean }) {
  return (
    <g>
      <rect x={x} y={y} width={NODE} height={Math.max(2, h)} rx={3} style={{ fill: `var(--${e})` }} />
      <text x={text} y={y + h / 2 - 1} textAnchor={end ? "end" : "start"} className="node-name">{EMOTION_NAME[e]}</text>
      <text x={text} y={y + h / 2 + 14} textAnchor={end ? "end" : "start"} className="node-n">{n}</text>
    </g>
  );
}
