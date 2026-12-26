import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { gsap } from "gsap";
import { ArrowUpRight, Check, Pause, Play, SkipForward, X } from "lucide-react";
import { clock, EMOTION_NAME, EMOTIONS, nameOf, plural, spoken } from "../lib/format";
import { useMarks } from "../lib/marks";
import { findMoments, KIND_NAME, lengthOf } from "../lib/moments";
import { usePlayer } from "../lib/player";
import { waiting, type QueueItem } from "../lib/queue";
import { buildTrace } from "../lib/trace";
import type { Emotion, Session } from "../utils/emotionEngine";
import { Drum } from "./Drum";
import { reducedMotion, useSettle } from "../lib/motion";
import { ripple } from "../lib/field";
import { tick } from "../lib/sound";
import { Roll } from "./Roll";
import { Scribe } from "./Scribe";
import { Swap } from "./Swap";

/**
 * The job, one line at a time: hear it, answer, move on. Works from the
 * keyboard, so a batch of recordings can be cleared without the mouse.
 */
export function Queue({ sessions }: { sessions: Session[] }) {
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const items = useMemo(() => waiting(sessions, skipped), [sessions, skipped]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const now = items.find((i) => i.key === chosen) ?? items[0];
  const autoplay = useRef(false);

  const next = useCallback((from: QueueItem) => {
    const at = items.findIndex((i) => i.key === from.key);
    setAsking(false);
    setChosen(items[at + 1]?.key ?? null);
  }, [items]);

  const list = useRef<HTMLOListElement>(null);
  const key = now?.key;
  useSettle(list, items.slice(0, 40).map((i) => i.key).join());
  useEffect(() => {
    const on = list.current?.querySelector<HTMLElement>(".is-on")?.parentElement;
    if (on) list.current?.scrollTo({ top: on.offsetTop - 60, behavior: "smooth" });
  }, [key]);

  if (!now) {
    return (
      <section className="queue-done">
        <h1>You’re <Scribe ink={["pen", "sad"]}>all caught up.</Scribe></h1>
        <p className="lead">{skipped.size ? <>You skipped {plural(skipped.size, "moment")}. <button type="button" className="ln" onClick={() => setSkipped(new Set())}>Bring them back</button></> : "Every moment has an answer. New ones appear here when you add a recording."}</p>
      </section>
    );
  }

  const count = new Set(items.map((i) => i.session.id)).size;
  return (
    <section className="queue">
      <header>
        <h1><Scribe shape="tremor" ink={["sad", "happy", "angry"]} delay={0.2}><Roll value={items.length} /> {items.length === 1 ? "moment" : "moments"}</Scribe> to hear</h1>
        <p className="lead">{spoken(lengthOf(items.map((i) => i.moment)))} of listening, from {plural(count, "recording")}.</p>
      </header>
      <NowPlaying
        item={now}
        asking={asking}
        autoplay={autoplay}
        onAsk={setAsking}
        onDone={() => next(now)}
        onSkip={() => {
          next(now);
          setSkipped((s) => new Set(s).add(now.key));
        }}
      />
      <ol className="queue-list" ref={list}>
        {items.slice(0, 40).map((i) => (
          <li key={i.key} data-key={i.key}>
            <button type="button" className={i.key === now.key ? "is-on" : undefined} aria-current={i.key === now.key || undefined} onClick={() => { setChosen(i.key); setAsking(false); }} style={{ "--tone": `var(--${i.moment.emotion})` } as React.CSSProperties}>
              <q>{i.moment.quote}</q>
              <small><span>{nameOf(i.session)}</span><time>{clock(i.moment.start)}</time></small>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function NowPlaying({ item, asking, autoplay, onAsk, onDone, onSkip }: {
  item: QueueItem;
  asking: boolean;
  /** Carries on playing into the next recording once someone has pressed play. */
  autoplay: React.MutableRefObject<boolean>;
  onAsk: (asking: boolean) => void;
  onDone: () => void;
  onSkip: () => void;
}) {
  const { session, moment } = item;
  const player = usePlayer(session);
  const { mark } = useMarks(session);
  const { audio, playing, playRange, pause, seek, timeRef } = player;
  const moments = useMemo(() => findMoments(session), [session]);
  const trace = useMemo(() => buildTrace(session), [session.peaks, session.transcript, session.duration]);
  const canPlay = audio === "ready";

  // Turn the drum to the line, then play it if they're already listening.
  useEffect(() => {
    if (autoplay.current && canPlay) return playRange(moment.start, moment.end);
    if (reducedMotion()) return seek(moment.start);
    const to = { t: timeRef.current };
    const turn = gsap.to(to, { t: moment.start + 0.4, duration: 0.9, ease: "power3.inOut", onUpdate: () => void (timeRef.current = to.t) });
    return () => void turn.kill();
  }, [moment.id, moment.start, moment.end, canPlay, autoplay, playRange, seek, timeRef]);

  const play = useCallback(() => {
    if (playing) return pause();
    autoplay.current = true;
    playRange(moment.start, moment.end);
  }, [autoplay, moment.start, moment.end, pause, playRange, playing]);
  const agree = useCallback(() => { mark(moment.id, { verdict: "right", heard: moment.emotion }); ripple(moment.emotion); tick(1.5); onDone(); }, [mark, moment.id, moment.emotion, onDone]);
  const correct = useCallback((heard?: Emotion) => { mark(moment.id, { verdict: "wrong", heard }); ripple(heard ?? "neutral"); tick(0.8); onDone(); }, [mark, moment.id, onDone]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest("input, textarea, select, [role=dialog]")) return;
      const k = e.key.toLowerCase();
      if (k === " " && !el.closest("button, a")) {
        e.preventDefault();
        if (canPlay) play();
      } else if (k === "y") agree();
      else if (k === "n") onAsk(true);
      else if (k === "s") onSkip();
      else if (k === "escape") onAsk(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [agree, canPlay, onAsk, onSkip, play]);

  return (
    <div className="now-card" style={{ "--tone": `var(--${moment.emotion})` } as React.CSSProperties}>
      <div className="lit-room"><Drum trace={trace} moments={moments} timeRef={timeRef} activeId={moment.id} alwaysLit onSeek={() => {}} /></div>
      <div className="now-words">
        <Swap id={item.key} className="now-quote">
        <p className="now-from"><Link viewTransition to={`/r/${session.id}?t=${moment.start}`}>{nameOf(session)} <ArrowUpRight size={14} aria-hidden="true" /></Link><time>{clock(moment.start)}</time></p>
        <q className={`said said-${moment.emotion}`}>{moment.quote}</q>
        <p className="now-why"><b>{KIND_NAME[moment.kind]}.</b> {moment.because}</p>
        </Swap>
        <div className="now-does">
          <button type="button" className="btn btn-pen btn-round" onClick={play} disabled={!canPlay} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause size={18} fill="currentColor" aria-hidden="true" /> : <Play size={18} fill="currentColor" aria-hidden="true" />}
          </button>
          <Swap id={asking ? "ask" : "answer"} className="now-answers">
          {asking ? (
            <div className="ask" role="group" aria-label="What do you hear?">
              <span>What do you hear?</span>
              {EMOTIONS.filter((e) => e !== moment.emotion).map((e) => (
                <button key={e} type="button" className="chip" onClick={() => correct(e)}><i className="dot" style={{ background: `var(--${e})` }} /> {EMOTION_NAME[e]}</button>
              ))}
              <button type="button" className="chip" onClick={() => correct()}>Not sure</button>
            </div>
          ) : (
            <>
              <button type="button" className="btn" onClick={agree}><Check size={16} aria-hidden="true" /> Sounds {moment.emotion} <kbd>Y</kbd></button>
              <button type="button" className="btn" onClick={() => onAsk(true)}><X size={16} aria-hidden="true" /> It doesn’t <kbd>N</kbd></button>
              <button type="button" className="quiet" onClick={onSkip}><SkipForward size={15} aria-hidden="true" /> Skip</button>
            </>
          )}
          </Swap>
        </div>
        {audio === "none" && <p className="mute small">No audio was kept for this one, so answer from the words.</p>}
        {audio === "failed" && <p className="mute small">The audio didn’t load. You can still open the recording.</p>}
      </div>
    </div>
  );
}
