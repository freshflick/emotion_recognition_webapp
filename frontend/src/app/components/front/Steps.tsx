import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { FileAudio } from "lucide-react";
import { clock } from "../../lib/format";
import { KIND_NAME, type Moment, type MomentKind } from "../../lib/moments";
import { SAMPLE } from "../../lib/sample";
import { allLines, mixOf, search } from "../../lib/terms";
import type { Trace } from "../../lib/trace";
import { useMedia } from "../../lib/useMedia";
import type { Mark } from "../../utils/emotionEngine";
import { Drum } from "../Drum";
import { reducedMotion } from "../../lib/motion";
import { MixBar, MixKey } from "../Find";
import { MomentCard } from "../MomentCard";
import { Scribe } from "../Scribe";

/** Four things you do with it. The panel beside them is the thing itself. */
export function Steps({ moments, trace, star }: { moments: Moment[]; trace: Trace; star: Moment }) {
  const root = useRef<HTMLElement>(null);
  const wide = useMedia("(min-width: 901px)");
  const [on, setOn] = useState(0);

  const steps: { id: string; title: ReactNode; text: string; demo: ReactNode; tone: string }[] = [
    { id: "add", title: <>Drop in a <Scribe>recording.</Scribe></>, text: "An interview, a call, a two-hour meeting. The trace draws itself while the audio is read, and you can carry on with something else.", demo: <Reading moments={moments} trace={trace} />, tone: "var(--pen)" },
    { id: "list", title: <>Get back a <Scribe ink="happy">short list.</Scribe></>, text: "Every marked line says why it’s there. Each one is compared with the rest of the same recording, so a quiet speaker is only measured against themselves.", demo: <Reasons moments={moments} />, tone: "var(--happy)" },
    { id: "judge", title: <>Agree, or <Scribe ink="angry">don’t.</Scribe></>, text: "Play the line and answer one question. Your correction replaces the label, and Emphona keeps count of how often you agreed.", demo: <Judge moment={star} />, tone: "var(--angry)" },
    { id: "ask", title: <>Ask across <Scribe ink="sad">all of them.</Scribe></>, text: "Search a word and see how people sound when they say it, compared with everything else they said.", demo: <Ask />, tone: "var(--sad)" },
  ];

  useLayoutEffect(() => {
    if (!wide) return;
    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>(".step").forEach((el, i) => {
        ScrollTrigger.create({ trigger: el, start: "top 55%", end: "bottom 55%", onToggle: (self) => self.isActive && setOn(i) });
      });
      gsap.fromTo(".steps-rail i", { scaleY: 0 }, { scaleY: 1, ease: "none", scrollTrigger: { trigger: ".steps-list", start: "top 55%", end: "bottom 55%", scrub: true } });
    }, root);
    return () => ctx.revert();
  }, [wide]);

  return (
    <section className="steps" id="how" ref={root}>
      <div className="steps-list">
        <span className="steps-rail" aria-hidden="true"><i /></span>
        {steps.map((s, i) => (
          <article key={s.id} className={`step ${on === i || !wide ? "is-on" : ""}`}>
            <h2>{s.title}</h2>
            <p>{s.text}</p>
            {!wide && <div className="demo">{s.demo}</div>}
          </article>
        ))}
      </div>
      {wide && (
        <div className="steps-view" style={{ "--tone": steps[on].tone } as React.CSSProperties}>
          {steps.map((s, i) => <div key={s.id} className={`demo ${on === i ? "is-on" : ""}`} aria-hidden={on !== i}>{s.demo}</div>)}
        </div>
      )}
    </section>
  );
}

function Reading({ moments, trace }: { moments: Moment[]; trace: Trace }) {
  const timeRef = useRef(trace.duration * 0.35);
  const label = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const show = () => {
      if (label.current) label.current.textContent = clock(timeRef.current);
      if (bar.current) bar.current.style.transform = `scaleX(${timeRef.current / trace.duration})`;
    };
    if (reducedMotion()) return show();
    const t = gsap.to(timeRef, { current: trace.duration - 0.2, duration: 15, ease: "none", repeat: -1, repeatDelay: 1.4, onUpdate: show });
    return () => void t.kill();
  }, [trace]);
  return (
    <div className="demo-read">
      <div className="lit-room"><Drum trace={trace} moments={moments} timeRef={timeRef} drawing /></div>
      <div className="demo-file">
        <FileAudio size={20} strokeWidth={1.6} aria-hidden="true" />
        <span><b>clinic-front-desk.m4a</b><small><span ref={label}>0:00</span> of {clock(trace.duration)}</small></span>
        <span className="demo-bar"><i ref={bar} /></span>
      </div>
    </div>
  );
}

function Reasons({ moments }: { moments: Moment[] }) {
  const picks = (["mismatch", "peak", "shift"] as MomentKind[]).flatMap((k) => moments.filter((m) => m.kind === k).slice(0, k === "mismatch" ? 2 : 1));
  return (
    <ul className="demo-reasons">
      {picks.map((m) => (
        <li key={m.id} style={{ "--tone": `var(--${m.emotion})` } as React.CSSProperties}>
          <small>{KIND_NAME[m.kind]}<time>{clock(m.start)}</time></small>
          <q>{m.quote}</q>
          <p>{m.because}</p>
        </li>
      ))}
    </ul>
  );
}

/** The real moment card, so what people try here is what they get. */
function Judge({ moment }: { moment: Moment }) {
  const [mark, setMark] = useState<Mark>({});
  return (
    <ol className="demo-judge">
      <MomentCard moment={moment} number={1} open playing={false} url={null} canPlay={false} name="Sample" mark={mark} onOpen={() => {}} onPlay={() => {}} onMark={(change) => setMark((m) => ({ ...m, ...change, hidden: undefined }))} />
    </ol>
  );
}

const TOPICS = ["reminders", "calendar", "price"];

function Ask() {
  const [topic, setTopic] = useState(TOPICS[0]);
  const lines = useMemo(() => allLines([SAMPLE]), []);
  const hits = useMemo(() => search(lines, topic), [lines, topic]);
  return (
    <div className="demo-ask">
      <div className="ask">{TOPICS.map((t) => <button key={t} type="button" className="chip" aria-pressed={t === topic} onClick={() => setTopic(t)}>{t}</button>)}</div>
      <div className="ask-bars">
        <span>“{topic}”</span><MixBar mix={mixOf(hits)} label={`Lines with ${topic}`} />
        <span>Everything</span><MixBar mix={mixOf(lines)} label="Every line" />
      </div>
      <MixKey />
      <ul className="ask-lines" key={topic}>
        {hits.slice(0, 3).map((h) => <li key={h.line.timestamp}><time>{clock(h.line.timestamp)}</time><span>{h.line.transcript}</span></li>)}
      </ul>
    </div>
  );
}
