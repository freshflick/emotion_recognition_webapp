import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { gsap } from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useTheme } from "next-themes";
import { Check, Moon, Sun } from "lucide-react";
import { clock } from "../lib/format";
import { findMoments } from "../lib/moments";
import { SAMPLE } from "../lib/sample";
import { buildTrace } from "../lib/trace";
import { glide, reducedMotion } from "../lib/motion";
import { Scribe } from "./Scribe";
import { Steps } from "./front/Steps";
import { Story } from "./front/Story";

gsap.registerPlugin(ScrollTrigger, SplitText, DrawSVGPlugin);

/** The front page. One interview, followed from the drum to a single line. */
export function Welcome() {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const moments = useMemo(() => findMoments(SAMPLE), []);
  const trace = useMemo(() => buildTrace(SAMPLE), []);
  // The line the story ends on: the clearest case of words and voice parting.
  const star = useMemo(() => moments.find((m) => m.kind === "mismatch") ?? moments[0], [moments]);
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (reducedMotion()) return;
    const ctx = gsap.context(() => {
      const words = SplitText.create(".claim .cut", { type: "words" });
      gsap.fromTo(words.words, { opacity: 0.16 }, { opacity: 1, stagger: 0.1, ease: "none", scrollTrigger: { trigger: ".claim", start: "top 72%", end: "bottom 62%", scrub: 0.4 } });
      gsap.utils.toArray<HTMLElement>("[data-rise]").forEach((el) => {
        gsap.from(el, { y: 30, opacity: 0, duration: 0.9, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 86%" } });
      });
      gsap.from(".mark-line", { drawSVG: "0%", ease: "none", scrollTrigger: { trigger: ".mark", start: "top 95%", end: "bottom 100%", scrub: 0.6 } });
      gsap.from(".mark-word", { yPercent: 34, ease: "none", scrollTrigger: { trigger: ".mark", start: "top bottom", end: "bottom bottom", scrub: 0.6 } });
    }, root);
    return () => ctx.revert();
  }, []);

  return (
    <div className="front" ref={root}>
      <header className="front-nav">
        <Link to="/" className="word">Emphona</Link>
        <nav aria-label="Main">
          <a href="#how">How it works</a>
          <a href="#more">What’s in it</a>
          <Link to="/sample">Sample</Link>
        </nav>
        <button type="button" className="icon-btn" onClick={() => glide(() => setTheme(dark ? "light" : "dark"))} aria-label={dark ? "Use the light theme" : "Use the dark theme"}>
          {dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </button>
        <Link className="front-in" to="/login">Sign in</Link>
        <Link className="btn btn-ink" to="/login">Get started</Link>
      </header>

      <main>
        <Story moments={moments} trace={trace} star={star} />

        <section className="claim">
          <p>
            <span className="cut">You can read a face across a table. You can’t read one in a forty-minute recording, and a transcript only keeps the words. Emphona keeps</span>{" "}
            <Scribe shape="tremor" ink={["happy", "angry"]}><span className="cut">how they were said.</span></Scribe>
          </p>
        </section>

        <Steps moments={moments} trace={trace} star={star} />
        <More />

        <section className="fair" data-rise>
          <h2><b>A second pair of <Scribe ink={["sad", "pen"]}>ears.</Scribe></b> Not a <Scribe shape="strike" ink="angry" delay={0.5}>lie detector.</Scribe></h2>
          <p>The labels are estimates and some will be wrong, which is why every one can be played, questioned and corrected. Record people only with their permission, and don’t use this to judge staff or students.</p>
          <div className="actions">
            <Link className="btn btn-ink btn-big" to="/login">Add a recording</Link>
            <Link className="btn btn-big" to="/sample">Try the sample</Link>
          </div>
        </section>
      </main>

      <footer className="mark">
        <p><span>Emphona, 2026</span><span>The interview on this page was written for the demo. Nobody was recorded.</span></p>
        <div aria-hidden="true">
          <span className="mark-word">Emphona</span>
          <svg viewBox="0 0 1200 200" preserveAspectRatio="none">
            <path className="mark-line" d="M0 100h150l18-24 22 52 26-92 30 132 30-150 28 124 24-70 20 40 16-12h190l14-12 18 24 16-18 14 6h170l16-34 20 76 24-108 28 120 24-88 20 54 16-20h244" />
          </svg>
        </div>
      </footer>
    </div>
  );
}

/** Everything else, one plain sentence each, beside the piece of the app it means. */
function More() {
  const [keep, setKeep] = useState(true);
  const talk = SAMPLE.transcript.slice(8, 12);
  return (
    <section className="more" id="more">
      <article data-rise style={{ "--tone": "var(--pen)" } as React.CSSProperties}>
        <p><b><Scribe ink="pen">Record in the room.</Scribe></b> Up to four people on one microphone. Each reads aloud for five seconds so their lines can be told apart.</p>
        <div className="voices">
          <span className="voice"><span>Speaker 1</span><span><Check size={15} aria-hidden="true" /> Ready</span></span>
          <span className="voice"><span>Speaker 2</span><span>Speak now, 3s</span></span>
        </div>
      </article>
      <article data-rise style={{ "--tone": "var(--sad)" } as React.CSSProperties}>
        <p><b><Scribe ink="sad">Follow one person.</Scribe></b> Choose whose feelings to look at. Everyone else is written down but never scored.</p>
        <ol className="more-lines">
          {talk.map((t) => <li key={t.timestamp} className={t.isSubject ? "" : "is-other"}><time>{clock(t.timestamp)}</time><span>{t.transcript}</span></li>)}
        </ol>
      </article>
      <article data-rise style={{ "--tone": "var(--happy)" } as React.CSSProperties}>
        <p><b><Scribe ink="happy">Take it with you.</Scribe></b> Moments, quotes and your notes as a spreadsheet, a PDF for the report, or a clip of a single line.</p>
        <ul className="more-files"><li>front-desk-1-21.wav</li><li>emphona-moments.csv</li><li>emotion-report.pdf</li></ul>
      </article>
      <article data-rise style={{ "--tone": "var(--angry)" } as React.CSSProperties}>
        <p><b><Scribe ink="angry">Decide what’s stored.</Scribe></b> Keep a live recording’s audio to replay it later, or save only the transcript.</p>
        <label className="switch">
          <input type="checkbox" role="switch" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          <span><b>Keep the audio</b><small>{keep ? "Moments can be replayed." : "Only words and scores are saved."}</small></span>
        </label>
      </article>
    </section>
  );
}
