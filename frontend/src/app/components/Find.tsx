import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { Search } from "lucide-react";
import { clock, day, EMOTION_NAME, EMOTIONS, nameOf, plural } from "../lib/format";
import { allLines, matcher, mixOf, search, tellingWords, type Hit, type Mix } from "../lib/terms";
import { useSessionStore, type Emotion } from "../utils/emotionEngine";
import { SessionLoadingIndicator } from "./SessionLoadingIndicator";
import { Scribe } from "./Scribe";

const pct = (n: number) => `${Math.round(n * 100)}%`;
const LIMIT = 60;

/** "How do people sound when they talk about this?" across every recording. */
export function Find() {
  const sessions = useSessionStore();
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const lines = useMemo(() => allLines(sessions), [sessions]);
  const words = useMemo(() => tellingWords(lines), [lines]);
  const hits = useMemo(() => search(lines, query), [lines, query]);
  const usual = useMemo(() => mixOf(lines), [lines]);
  const ask = (q: string) => setParams(q ? { q } : {}, { replace: true, viewTransition: true });

  return (
    <>
      <header className="head-block">
        <h1>How do people sound when they talk about <Scribe ink={["sad", "happy"]}>something?</Scribe></h1>
        <p className="lead">Search a word across every recording and compare its lines with everything else that was said.</p>
      </header>
      <label className="search">
        <Search size={20} aria-hidden="true" />
        <span className="sr-only">Word or phrase</span>
        <input type="search" value={query} placeholder="Try a product, a person or a topic" onChange={(e) => ask(e.target.value)} autoComplete="off" />
      </label>

      <SessionLoadingIndicator>
        {!query.trim() && (words.length > 0 ? (
          <section>
            <h2>Words that sound different</h2>
            <p className="mute">Used at least three times, and said with more feeling than usual.</p>
            <ul className="words">
              {words.map((w) => (
                <li key={`${w.term}-${w.emotion}`}>
                  <button type="button" onClick={() => ask(w.term)}>
                    <span className="under" style={{ "--tone": `var(--${w.emotion})` } as React.CSSProperties}>{w.term}</span>
                    <small>{EMOTION_NAME[w.emotion]} in {pct(w.share)} of {plural(w.count, "line")}, usually {pct(w.usual)}</small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="mute">{lines.length ? "No word stands out yet. This fills in as you add recordings." : "Add a recording first, then search what was said in it."}</p>
        ))}

        {query.trim() && (hits.length ? (
          <>
            <Compare term={query.trim()} mix={mixOf(hits)} usual={usual} count={hits.length} total={lines.length} />
            <Hits hits={hits} query={query} />
          </>
        ) : (
          <p className="mute">Nobody says “{query.trim()}” in your recordings.</p>
        ))}
      </SessionLoadingIndicator>
    </>
  );
}

export function MixBar({ mix, label }: { mix: Mix; label: string }) {
  const parts = EMOTIONS.filter((e) => mix[e] > 0.004);
  return (
    <div className="mix" role="img" aria-label={`${label}: ${parts.map((e) => `${EMOTION_NAME[e]} ${pct(mix[e])}`).join(", ")}`}>
      {parts.map((e) => (
        <span key={e} className={`mix-${e}`} style={{ flexGrow: mix[e] }} title={`${EMOTION_NAME[e]} ${pct(mix[e])}`}>
          {mix[e] >= 0.12 && pct(mix[e])}
        </span>
      ))}
    </div>
  );
}

export function MixKey() {
  return (
    <ul className="key" aria-label="Colours">
      {EMOTIONS.map((e) => <li key={e}><i className="dot" style={{ background: `var(--${e})` }} />{EMOTION_NAME[e]}</li>)}
    </ul>
  );
}

function verdict(term: string, mix: Mix, usual: Mix, count: number): string {
  const gap = (["happy", "sad", "angry"] as Emotion[])
    .map((e) => ({ e, lift: mix[e] - usual[e] }))
    .sort((a, b) => Math.abs(b.lift) - Math.abs(a.lift))[0];
  if (Math.abs(gap.lift) < 0.1) return `Lines with “${term}” sound much like everything else.`;
  const few = count < 5 ? " That’s only a few lines, so treat it as a hint." : "";
  return `Lines with “${term}” sound ${gap.e} ${gap.lift > 0 ? "more" : "less"} often than the rest: ${pct(mix[gap.e])} against ${pct(usual[gap.e])}.${few}`;
}

function Compare({ term, mix, usual, count, total }: { term: string; mix: Mix; usual: Mix; count: number; total: number }) {
  return (
    <section className="compare">
      <p className="lead">{verdict(term, mix, usual, count)}</p>
      <dl>
        <div><dt>“{term}” <small>{plural(count, "line")}</small></dt><dd><MixBar mix={mix} label={`Lines with ${term}`} /></dd></div>
        <div><dt>Everything <small>{plural(total, "line")}</small></dt><dd><MixBar mix={usual} label="Every line" /></dd></div>
      </dl>
      <MixKey />
    </section>
  );
}

function Hits({ hits, query }: { hits: Hit[]; query: string }) {
  const groups = new Map<string, Hit[]>();
  for (const h of hits.slice(0, LIMIT)) groups.set(h.session.id, [...(groups.get(h.session.id) ?? []), h]);
  return (
    <section>
      {[...groups.values()].map((group) => (
        <div key={group[0].session.id} className="hit-group">
          <h2>{nameOf(group[0].session)} <small>{day(group[0].session.timestamp)}</small></h2>
          <ul>
            {group.map(({ session, line, emotion }) => (
              <li key={line.timestamp}>
                <Link viewTransition to={`/r/${session.id}?t=${line.timestamp}`} className="hit">
                  <time>{clock(line.timestamp)}</time>
                  <span className="hit-text"><Highlight text={line.transcript ?? ""} query={query} tone={emotion} /></span>
                  <small>{EMOTION_NAME[emotion]}</small>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {hits.length > LIMIT && <p className="mute">Showing the first {LIMIT} of {hits.length} lines.</p>}
    </section>
  );
}

/** Underline the searched word in the colour of how the line sounded. */
function Highlight({ text, query, tone }: { text: string; query: string; tone: Emotion }) {
  const found = matcher(query)?.exec(text);
  if (!found) return <>{text}</>;
  const start = found.index + found[1].length;
  const end = start + found[2].length;
  return (
    <>
      {text.slice(0, start)}
      <mark className="under" style={{ "--tone": `var(--${tone})` } as React.CSSProperties}>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}
