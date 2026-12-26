import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { Check, Play, X } from "lucide-react";
import { clock, EMOTION_NAME } from "../../lib/format";
import { KIND_NAME, type Moment } from "../../lib/moments";
import { SAMPLE } from "../../lib/sample";
import type { Trace } from "../../lib/trace";
import type { Emotion } from "../../utils/emotionEngine";
import { Scribe } from "../Scribe";
import { Drum, type DrumHandle } from "../Drum";
import { reducedMotion } from "../../lib/motion";

gsap.registerPlugin(ScrollTrigger, SplitText);

/** Where in the scroll each caption takes over. */
const BEATS = [0.36, 0.52, 0.7, 0.86];

/**
 * The opening. A drum too big for the screen turns with its moments pinned to
 * it, then its paper peels off and becomes the trace inside the real app.
 */
export function Story({ moments, trace, star }: { moments: Moment[]; trace: Trace; star: Moment }) {
  const navigate = useNavigate();
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const drum = useRef<DrumHandle>(null);
  const timeRef = useRef(star.start - 5);
  const [idle, setIdle] = useState(true);
  const [beat, setBeat] = useState(-1);

  useLayoutEffect(() => {
    const mm = gsap.matchMedia(root);

    if (!reducedMotion()) mm.add("(min-width: 1px)", () => {
      const title = SplitText.create(".hero .cut", { type: "words,chars", mask: "words" });
      gsap.timeline({ defaults: { ease: "power4.out" } })
        .from(title.chars, { yPercent: 110, duration: 1.1, stagger: 0.016 })
        .from(".hero-rest", { y: 18, opacity: 0, duration: 0.9, stagger: 0.08 }, 0.4)
        .from(".story-drum", { yPercent: 16, opacity: 0, duration: 1.7, ease: "power3.out" }, 0.05);
      return () => title.revert();
    });

    const tell = (narrow: boolean) => {
      const { pose, refresh } = drum.current!;
      const W = stage.current!.clientWidth;
      const H = stage.current!.clientHeight;
      const close = narrow
        ? { flat: 0, lit: moments.length, ink: 1, at: 0.5, top: 0.62, bottom: 1.18, radius: Math.min(W * 0.52, 330), tilt: 0.17 }
        : { flat: 0, lit: moments.length, ink: 1, at: 0.5, top: 0.59, bottom: 1.2, radius: Math.min(W * 0.33, H * 0.62), tilt: 0.17 };
      gsap.set(pose, close);
      refresh();
      gsap.timeline({
        defaults: { ease: "none" },
        onUpdate: refresh,
        scrollTrigger: {
          trigger: root.current,
          start: "top top",
          end: "bottom bottom",
          scrub: reducedMotion() ? true : 0.6,
          invalidateOnRefresh: true,
          onUpdate: ({ progress }) => {
            setIdle(progress < 0.01);
            setBeat(BEATS.filter((at) => progress >= at).length - 1);
          },
        },
      })
        .to(".hero", { autoAlpha: 0, yPercent: -14, duration: 1, ease: "power1.in" }, 0)
        .to(".pins", { autoAlpha: 0, duration: 0.5 }, 0)
        .to(".lights", { opacity: 0.42, duration: 1.6 }, 0.2)
        // Pull back until the whole drum is in view, then let the paper go.
        .to(pose, { top: narrow ? 0.3 : 0.2, bottom: 0.8, radius: narrow ? W * 0.33 : Math.min(W * 0.2, H * 0.32), tilt: 0.13, duration: 1.5, ease: "power2.inOut" }, 0)
        .fromTo(".win", { autoAlpha: 0, scale: 0.94, yPercent: 5 }, { autoAlpha: 1, scale: 1, yPercent: 0, duration: 1.2, ease: "power2.out" }, 1.45)
        .to(pose, { flat: 1, duration: 1.5, ease: "power2.inOut" }, 1.3)
        .fromTo(".win-side > *, .win-foot", { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.5, stagger: 0.08 }, 2.5)
        .set(pose, { lit: 0 }, 1.25)
        .to(pose, { ink: 0.34, duration: 0.6 }, 4)
        .to(pose, { lit: moments.length, duration: 1.2 }, 4.05)
        .to(timeRef, { current: star.start + 1.2, duration: 0.9, ease: "power2.inOut" }, 5.4)
        .to({}, { duration: 2 }, 6.3);
      return () => void gsap.set(pose, close);
    };
    mm.add("(min-width: 901px)", () => tell(false));
    mm.add("(max-width: 900px)", () => tell(true));
    return () => mm.revert();
  }, [moments, star]);

  return (
    <section className="story" ref={root}>
      <div className={`story-stage ${beat >= 0 ? "is-docked" : ""}`} ref={stage}>
        <div className="lights" aria-hidden="true"><i /><i /><i /></div>
        <div className="win" aria-hidden={beat < 0}>
          <Window moments={moments} star={star} beat={beat} slot={slot} />
        </div>

        <div className="story-drum lit-room">
          <Drum
            handle={drum}
            trace={trace}
            moments={moments}
            timeRef={timeRef}
            slotRef={slot}
            idle={idle}
            alwaysLit={beat < 0}
            activeId={beat >= 2 ? star.id : null}
            onPick={(m) => navigate(`/sample?t=${m.start}`)}
          />
          <Pins moments={moments} drum={drum} />
        </div>

        <div className="hero">
          <h1><span className="cut">Hear the part that</span> <Scribe shape="tremor" ink={["sad", "happy", "angry"]} delay={0.9}><span className="cut">matters.</span></Scribe></h1>
          <p className="hero-rest">Emphona listens to your interviews, calls and meetings, and marks the few lines worth hearing again.</p>
          <div className="actions hero-rest">
            <Link className="btn btn-ink btn-big" to="/login">Add a recording</Link>
            <Link className="btn btn-big" to="/sample"><Play size={15} fill="currentColor" aria-hidden="true" /> Try the sample</Link>
          </div>
        </div>

        <div className="captions" aria-live="off">
          <Caption on={beat === 0} bright="One interview, a minute to a row." dim="Six and a half minutes, and most of it is ordinary." />
          <Caption on={beat === 1} bright={`${["No", "One", "Two", "Three", "Four", "Five", "Six"][moments.length] ?? moments.length} lines aren’t.`} dim="Marked where the mood turns, where something stands out, or where voice and words disagree." />
          <Caption on={beat === 2} bright={`“${star.quote}”`} dim={<>The words say so. <Scribe key={String(beat === 2)} ink="angry">The voice doesn’t.</Scribe></>} />
          <Caption on={beat === 3} bright="You have the last word." dim="Say what you heard, leave a note, and go to the next one." />
        </div>
      </div>
    </section>
  );
}

function Caption({ on, bright, dim }: { on: boolean; bright: string; dim: ReactNode }) {
  return <p className={`caption ${on ? "is-on" : ""}`}><b>{bright}</b> {dim}</p>;
}

/** The review page in miniature. The drum's paper lands in `slot`. */
function Window({ moments, star, beat, slot }: { moments: Moment[]; star: Moment; beat: number; slot: React.RefObject<HTMLDivElement> }) {
  const at = SAMPLE.transcript.findIndex((t) => t.timestamp === star.start);
  const lines = SAMPLE.transcript.slice(at - 1, at + 2);
  return (
    <>
      <div className="win-main">
        <header><b>Front desk at a clinic</b><span>{clock(SAMPLE.duration)}</span></header>
        <div className="win-slot" ref={slot} />
        <ol className="win-lines win-foot">
          {lines.map((l) => (
            <li key={l.timestamp} className={l.timestamp === star.start && beat >= 2 ? "is-now" : l.isSubject ? "" : "is-other"}>
              <time>{clock(l.timestamp)}</time><span>{l.transcript}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="win-side">
        <header><b>Moments</b><span>{beat >= 3 ? 1 : 0} of {moments.length} checked</span></header>
        {moments.map((m, i) => {
          const open = m.id === star.id && beat >= 2;
          return (
            <div key={m.id} className={`win-moment ${open ? "is-open" : ""} ${beat >= 1 ? "is-lit" : ""}`} style={{ "--tone": `var(--${m.emotion})` } as React.CSSProperties}>
              <i>{i + 1}</i>
              <div>
                <small>{KIND_NAME[m.kind]}<time>{clock(m.start)}</time></small>
                <q>{m.quote}</q>
                <div className="win-more">
                  <div>
                    <Reading name="Words" emotion={m.line.textEmotion?.label ?? "neutral"} value={m.line.textEmotion?.confidence ?? 0} />
                    <Reading name="Voice" emotion={m.line.audioEmotion?.label ?? "neutral"} value={m.line.audioEmotion?.confidence ?? 0} />
                    <span className="win-ask">
                      <span className={`chip ${beat >= 3 ? "is-on" : ""}`}><Check size={13} /> Yes, {m.emotion}</span>
                      <span className="chip"><X size={13} /> No</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Reading({ name, emotion, value }: { name: string; emotion: Emotion; value: number }) {
  return (
    <span className="win-reading">
      <span>{name}</span>
      <span className="bar"><i style={{ width: `${value * 100}%`, background: `var(--${emotion})` }} /></span>
      <span>{EMOTION_NAME[emotion]}</span>
    </span>
  );
}

/** Glass cards that ride round the drum on the moments they belong to. */
function Pins({ moments, drum }: { moments: Moment[]; drum: React.RefObject<DrumHandle> }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const cards = [...el.querySelectorAll<HTMLElement>(".pin")];
    const strings = [...el.querySelectorAll<SVGLineElement>("line")];
    const lean = { x: 0, y: 0 };
    const leanX = gsap.quickTo(lean, "x", { duration: 1.2, ease: "power3.out" });
    const leanY = gsap.quickTo(lean, "y", { duration: 1.2, ease: "power3.out" });
    const move = (e: PointerEvent) => {
      leanX((e.clientX / window.innerWidth - 0.5) * -26);
      leanY((e.clientY / window.innerHeight - 0.5) * -16);
    };
    const place = () => {
      if (Number(getComputedStyle(el).opacity) < 0.02) return;
      const W = el.clientWidth;
      const H = el.clientHeight;
      const spots = moments.map((m) => drum.current?.locate(m.id) ?? null);
      // A phone has room for one card, so it goes to whichever faces you.
      const nearest = W < 560 ? spots.reduce((best, p, i) => (p && p.y < H - 40 && p.front > (spots[best]?.front ?? -1) ? i : best), -1) : null;
      moments.forEach((_, i) => {
        const p = spots[i];
        const card = cards[i];
        const string = strings[i];
        if (!p || !card || !string) return;
        const w = card.offsetWidth;
        const h = card.offsetHeight;
        const side = p.x < W / 2 ? -1 : 1;
        // Closer to the front stands further off the drum.
        const depth = gsap.utils.clamp(0, 1, (p.front - 0.12) / 0.5);
        const room = gsap.utils.clamp(0, 1, (H - 26 - p.y) / 60);
        const x = gsap.utils.clamp(10, W - w - 10, p.x + side * (60 + 90 * p.front) + lean.x * p.front - (side < 0 ? w : 0));
        const y = p.y - h - 46 - i * 5 + lean.y * p.front;
        const shown = nearest === null || nearest === i ? depth * room : 0;
        gsap.set(card, { x, y, opacity: shown, scale: 0.86 + 0.14 * depth, visibility: shown > 0.02 ? "visible" : "hidden" });
        string.setAttribute("x1", String(p.x));
        string.setAttribute("y1", String(p.y - 10));
        string.setAttribute("x2", String(side < 0 ? x + w - 22 : x + 22));
        string.setAttribute("y2", String(y + h));
        string.style.opacity = String(shown * 0.7);
      });
    };
    gsap.ticker.add(place);
    if (!reducedMotion()) window.addEventListener("pointermove", move, { passive: true });
    return () => {
      gsap.ticker.remove(place);
      window.removeEventListener("pointermove", move);
    };
  }, [moments, drum]);

  return (
    <div className="pins" ref={root} aria-hidden="true">
      <svg>{moments.map((m) => <line key={m.id} style={{ stroke: `var(--${m.emotion})` }} />)}</svg>
      {moments.map((m) => (
        <div key={m.id} className="pin" style={{ "--tone": `var(--${m.emotion})` } as React.CSSProperties}>
          <small><i className="dot" style={{ background: "var(--tone)" }} />{m.kind === "mismatch" ? `Says ${m.line.textEmotion?.label}, sounds ${m.line.audioEmotion?.label}` : `Sounds ${m.emotion}`}</small>
          <q>{m.quote.length > 58 ? `${m.quote.slice(0, 55).replace(/\s\S*$/, "")}…` : m.quote}</q>
        </div>
      ))}
    </div>
  );
}
