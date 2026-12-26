import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ChevronLeft, Copy, Palette, Pause, Play, SkipBack, SkipForward, Star } from "lucide-react";
import { toast } from "sonner";
import { useSessions } from "../contexts/SessionsContext";
import { clock, day, EMOTION_NAME, EMOTIONS, nameOf, spoken } from "../lib/format";
import { useMarks } from "../lib/marks";
import { findMoments, heardAs, keyOf, lengthOf, summarise, type Moment } from "../lib/moments";
import { useSettle } from "../lib/motion";
import { usePlayer } from "../lib/player";
import { SAMPLE } from "../lib/sample";
import { buildTrace, spansOf } from "../lib/trace";
import { useSessionStore, type Session, type TranscriptEntry } from "../utils/emotionEngine";
import { Drum, type DrumHandle } from "./Drum";
import { LoadingPanel } from "./LoadingPanel";
import { MomentCard } from "./MomentCard";
import { Roll } from "./Roll";

const SPEEDS = [1, 1.5, 2];

export function Review() {
  const { id } = useParams();
  const session = useSessionStore().find((s) => s.id === id);
  const { isLoadingSessions } = useSessions();
  if (session) return <Sheet key={session.id} session={session} />;
  if (isLoadingSessions) return <LoadingPanel title="Opening the recording" />;
  return (
    <div className="empty">
      <h1>That recording isn’t here</h1>
      <p>It may have been deleted, or it belongs to another account.</p>
      <Link viewTransition className="btn" to="/">Back to recordings</Link>
    </div>
  );
}

/** The sample opens for anyone. Notes on it last until the page is closed. */
export function SampleReview() {
  const [session, setSession] = useState<Session>(SAMPLE);
  const change = useCallback((patch: Partial<Session>) => setSession((s) => ({ ...s, ...patch })), []);
  return <Sheet session={session} onLocal={change} sample />;
}

function Sheet({ session, onLocal, sample = false }: { session: Session; onLocal?: (patch: Partial<Session>) => void; sample?: boolean }) {
  const [params, setParams] = useSearchParams();
  const { isMock } = useSessions();
  const moments = useMemo(() => findMoments(session), [session]);
  const trace = useMemo(() => buildTrace(session), [session.peaks, session.transcript, session.duration]);
  const spans = useMemo(() => spansOf(session), [session]);
  const player = usePlayer(session);
  const { mark, rename } = useMarks(session, onLocal);
  const [active, setActive] = useState<string | null>(null);
  const [tinted, setTinted] = useState(false);
  const drum = useRef<DrumHandle>(null);
  const { audio, playing, seek, playRange, toggle, pause, timeRef } = player;
  const canPlay = audio === "ready";

  // Arrive at a line from a link, then peel the paper off the drum.
  const asked = useRef(params.get("t"));
  useEffect(() => {
    const t = Number(asked.current);
    if (asked.current !== null && Number.isFinite(t)) {
      seek(t);
      const m = moments.find((x) => Math.abs(x.start - t) < 1);
      if (m) setActive(m.id);
      setParams({}, { replace: true, viewTransition: true });
    }
    const wait = setTimeout(() => drum.current?.unroll(1), 460);
    return () => clearTimeout(wait);
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = useCallback((m: Moment, play = true) => {
    setActive(m.id);
    if (play && canPlay) playRange(m.start, m.end);
    else seek(m.start);
    document.getElementById(`moment-${m.id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [canPlay, playRange, seek]);

  const step = useCallback((by: 1 | -1) => {
    if (!moments.length) return;
    const at = moments.findIndex((m) => m.id === active);
    const next = at >= 0
      ? moments[at + by]
      : by > 0 ? moments.find((m) => m.start >= timeRef.current) ?? moments[0] : [...moments].reverse().find((m) => m.start < timeRef.current);
    if (next) pick(next);
  }, [active, moments, pick, timeRef]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest("input, textarea, select, [role=dialog]")) return;
      if (e.key === " " && !el.closest("button, a")) {
        e.preventDefault();
        if (canPlay) toggle();
      } else if (e.key === "ArrowRight" || e.key === "j") {
        e.preventDefault();
        step(1);
      } else if (e.key === "ArrowLeft" || e.key === "k") {
        e.preventDefault();
        step(-1);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [canPlay, step, toggle]);

  const list = useRef<HTMLOListElement>(null);
  useSettle(list, moments.map((m) => m.id).join());
  const name = nameOf(session);
  const checked = moments.filter((m) => session.marks?.[m.id]?.verdict).length;
  const activeMoment = moments.find((m) => m.id === active);
  const inside = (m: Moment) => playing && active === m.id;

  const copyNotes = async () => {
    const text = [
      name,
      summarise(session, moments),
      "",
      ...moments.map((m) => {
        const own = session.marks?.[m.id];
        return [
          `${clock(m.start)}  "${m.quote}"`,
          `  ${m.because}${own?.heard ? ` You heard ${own.heard}.` : ""}`,
          own?.note ? `  Note: ${own.note}` : "",
        ].filter(Boolean).join("\n");
      }),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Moments and notes copied");
    } catch {
      toast.error("The browser blocked copying. Allow clipboard access and try again.");
    }
  };

  return (
    <article className="bench">
      <header className="bench-head">
        <Link viewTransition className="back" to="/"><ChevronLeft size={16} aria-hidden="true" /> {sample ? "Back" : "Home"}</Link>
        <Title key={session.id} name={name} onSave={rename} fixed={sample} />
        <p className="lead">{summarise(session, moments)}</p>
        <p className="facts">
          <span>{sample ? "Made up for this demo" : day(session.timestamp)}</span>
          <span>{spoken(session.duration)}</span>
          {moments.length > 0 && <span>{spoken(lengthOf(moments))} marked</span>}
          {(session.subjectName || session.subjectSpeaker) && (session.speakerCount ?? 1) > 1 && <span>Listening to {session.subjectName || session.subjectSpeaker}</span>}
        </p>
        <div className="actions">
          <button type="button" className="chip" aria-pressed={tinted} onClick={() => setTinted((v) => !v)}><Palette size={15} aria-hidden="true" /> Colour every line</button>
          <button type="button" className="chip" onClick={() => void copyNotes()}><Copy size={14} aria-hidden="true" /> Copy moments</button>
        </div>
      </header>

      <div className="bench-main">
        {!isMock && session.emotionData.some((l) => l.isMock) && <p className="notice">These results are random placeholders from test mode.</p>}
        <div className="sheet lit-room" style={{ "--turns": trace.turns } as React.CSSProperties}>
          <Drum
            handle={drum}
            trace={trace}
            moments={moments}
            spans={spans}
            tinted={tinted}
            timeRef={timeRef}
            activeId={active}
            onSeek={(t) => seek(t)}
            onPick={(m) => pick(m)}
          />
          <input
            className="sr-only"
            type="range"
            min={0}
            max={Math.floor(session.duration)}
            value={Math.floor(player.time)}
            aria-label="Position in the recording"
            aria-valuetext={`${clock(player.time)} of ${clock(session.duration)}`}
            onChange={(e) => seek(Number(e.target.value))}
          />
        </div>

        <div className="transport">
          <button type="button" className="icon-btn" onClick={() => step(-1)} disabled={!moments.length} aria-label="Previous moment"><SkipBack size={18} aria-hidden="true" /></button>
          <button type="button" className="btn btn-pen btn-round" onClick={toggle} disabled={!canPlay} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause size={18} fill="currentColor" aria-hidden="true" /> : <Play size={18} fill="currentColor" aria-hidden="true" />}
          </button>
          <button type="button" className="icon-btn" onClick={() => step(1)} disabled={!moments.length} aria-label="Next moment"><SkipForward size={18} aria-hidden="true" /></button>
          <span className="clock">{clock(player.time)} <span>/ {clock(session.duration)}</span></span>
          {canPlay && (
            <button type="button" className="chip" onClick={() => player.setRate(SPEEDS[(SPEEDS.indexOf(player.rate) + 1) % SPEEDS.length])} aria-label={`Speed, ${player.rate} times`}>{player.rate}×</button>
          )}
          <ul className="key" aria-label="Colours">
            {EMOTIONS.map((e) => <li key={e}><i className="dot" style={{ background: `var(--${e})` }} />{EMOTION_NAME[e]}</li>)}
          </ul>
        </div>
        <AudioNote state={audio} sample={sample} measured={trace.measured} />

        <Transcript
          session={session}
          moments={moments}
          time={player.time}
          tinted={tinted}
          onPlay={(entry) => {
            const m = moments.find((x) => x.id === keyOf(entry));
            if (m) return pick(m);
            setActive(null);
            if (canPlay) playRange(entry.timestamp, entry.emotion?.end ?? entry.timestamp + 6);
            else seek(entry.timestamp);
          }}
          onMark={(entry) => {
            const key = keyOf(entry);
            const m = moments.find((x) => x.id === key);
            if (!m) {
              mark(key, { added: true, hidden: undefined });
              setActive(key);
            } else mark(key, m.kind === "yours" ? { added: undefined } : { added: undefined, hidden: true });
          }}
        />
      </div>

      <aside className="bench-side" aria-label="Moments">
        <header><h2>Moments</h2>{moments.length > 0 && <span><Roll value={checked} /> of {moments.length} checked</span>}</header>
        {moments.length > 0 && <progress className="progress" max={moments.length} value={checked} aria-label="Moments checked" />}
        {moments.length ? (
          <ol className="moments" ref={list}>
            {moments.map((m, i) => (
              <MomentCard
                key={m.id}
                moment={m}
                number={i + 1}
                open={active === m.id}
                playing={inside(m)}
                canPlay={canPlay}
                url={player.url}
                name={name}
                mark={session.marks?.[m.id]}
                onOpen={() => (active === m.id ? setActive(null) : pick(m, false))}
                onPlay={() => (inside(m) ? pause() : pick(m))}
                onMark={(change) => mark(m.id, change)}
              />
            ))}
          </ol>
        ) : (
          <p className="mute">No line stood out enough to mark. Use the star beside any line in the transcript to add your own.</p>
        )}
      </aside>
      <p className="sr-only" aria-live="polite">{activeMoment ? `Moment at ${clock(activeMoment.start)}. ${activeMoment.because}` : ""}</p>
    </article>
  );
}

function Title({ name, onSave, fixed }: { name: string; onSave: (name: string) => void; fixed: boolean }) {
  const [draft, setDraft] = useState(name);
  if (fixed) return <h1>{name}</h1>;
  return (
    <h1>
      <input
        className="title"
        aria-label="Name of this recording"
        value={draft}
        maxLength={120}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={() => {
          if (!draft.trim()) setDraft(name);
          else if (draft.trim() !== name) onSave(draft);
        }}
      />
    </h1>
  );
}

function AudioNote({ state, sample, measured }: { state: string; sample: boolean; measured: boolean }) {
  if (sample) return <p className="mute small">Nobody was recorded for this. The words and scores were written by hand, and a hum stands in for the voice.</p>;
  const parts = [
    state === "loading" && "Fetching the audio.",
    state === "none" && "No audio was kept for this recording, so lines can be read but not replayed.",
    state === "failed" && "The audio didn’t load. The moments and transcript still work.",
    !measured && "The trace is drawn from the pace of the transcript, because loudness wasn’t stored when this was made.",
  ].filter(Boolean);
  return parts.length ? <p className="mute small">{parts.join(" ")}</p> : null;
}

function Transcript({ session, moments, time, tinted, onPlay, onMark }: {
  session: Session;
  moments: Moment[];
  time: number;
  tinted: boolean;
  onPlay: (entry: TranscriptEntry) => void;
  onMark: (entry: TranscriptEntry) => void;
}) {
  const box = useRef<HTMLOListElement>(null);
  const entries = session.transcript.filter((t) => t.transcript.trim());
  const now = entries.reduce((found, entry, i) => (entry.timestamp <= time + 0.1 ? i : found), -1);
  const marked = new Map(moments.map((m, i) => [m.id, { m, n: i + 1 }]));

  // Follow along while playing, or when a moment is opened from elsewhere, but
  // never move the page itself.
  useEffect(() => {
    const el = box.current;
    const line = el?.children[now] as HTMLElement | undefined;
    if (!el || !line || el.scrollHeight <= el.clientHeight) return;
    el.scrollTo({ top: line.offsetTop - el.clientHeight / 3, behavior: "smooth" });
  }, [now]);

  const several = entries.some((e) => !e.isSubject);
  return (
    <ol className="lines" ref={box}>
      {entries.map((entry, i) => {
        const hit = entry.isSubject ? marked.get(keyOf(entry)) : undefined;
        const tone = entry.emotion && (hit || tinted) ? heardAs(entry.emotion, session.marks?.[keyOf(entry)]) : null;
        return (
          <li key={i} className={`line ${entry.isSubject ? "" : "is-other"} ${i === now ? "is-now" : ""} ${hit ? "is-marked" : ""}`}>
            <button type="button" className="line-main" onClick={() => onPlay(entry)}>
              <time>{clock(entry.timestamp)}</time>
              <span>
                {several && (i === 0 || entries[i - 1].speaker !== entry.speaker) && <b>{entry.isSubject ? session.subjectName || (entry.speaker === "Speaker 1" && several ? "Speaker" : entry.speaker) : entry.speaker}</b>}
                <span className={tone ? "under" : undefined} style={tone ? ({ "--tone": `var(--${tone})` } as React.CSSProperties) : undefined}>{entry.transcript}</span>
                {tone && <span className="sr-only"> ({EMOTION_NAME[tone]})</span>}
              </span>
            </button>
            {entry.emotion && (
              <button type="button" className="line-mark" aria-pressed={Boolean(hit)} aria-label={hit ? "Remove from moments" : "Mark this line"} title={hit ? "Remove from moments" : "Mark this line"} onClick={() => onMark(entry)}>
                <Star size={15} fill={hit ? "currentColor" : "none"} aria-hidden="true" />
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
