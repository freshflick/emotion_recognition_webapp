import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { gsap } from "gsap";
import { Check, FileAudio, Mic, Square, Upload } from "lucide-react";
import { toast } from "sonner";
import { problemWith, useAnalysis, type Job } from "../contexts/AnalysisContext";
import { useSessions } from "../contexts/SessionsContext";
import { clock, spoken } from "../lib/format";
import { findMoments } from "../lib/moments";
import { buildTrace } from "../lib/trace";
import { Drum } from "./Drum";
import { LoadingPanel } from "./LoadingPanel";
import { Roll } from "./Roll";
import { Fold, Swap } from "./Swap";
import { glide } from "../lib/motion";
import { Scribe } from "./Scribe";

const SUBJECT_SAMPLE_SECONDS = 5;

export function FileAnalysis() {
  const navigate = useNavigate();
  const { job, finished } = useAnalysis();

  // Open the result, but only for someone who watched it finish here.
  const watching = useRef(false);
  useEffect(() => {
    if (job) watching.current = true;
    else if (finished && watching.current) navigate(`/r/${finished}`, { replace: true, viewTransition: true });
  }, [job, finished, navigate]);

  // Hold the last picture while the review opens, so nothing flashes in between.
  const last = useRef(job);
  if (job) last.current = job;
  const shown = job ?? (finished && watching.current ? last.current : null);
  return shown ? <Progress job={shown} /> : <Choose />;
}

function Choose() {
  const { start } = useAnalysis();
  const { health, isCheckingHealth } = useSessions();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [onePerson, setOnePerson] = useState(false);
  const [sample, setSample] = useState<Blob | null>(null);
  const [name, setName] = useState("");
  const offline = !isCheckingHealth && !health;

  const choose = (next: File | undefined) => {
    if (!next) return;
    const problem = problemWith(next);
    if (problem) return void toast.error(problem);
    setFile(next);
  };

  return (
    <>
      <header className="head-block">
        <h1>Add a <Scribe>recording</Scribe></h1>
        <p className="lead">An interview, a call, a meeting. Longer is fine, that’s what this is for.</p>
      </header>
      {offline && <p className="notice is-bad">The analysis service can’t be reached. Check your connection and reload the page.</p>}

      <div className="add">
      <div className="narrow">
        <button type="button" className={`drop ${file ? "has-file" : ""}`} onClick={() => input.current?.click()}>
          {file ? <FileAudio size={26} strokeWidth={1.5} aria-hidden="true" /> : <Upload size={26} strokeWidth={1.5} aria-hidden="true" />}
          <b>{file ? file.name : "Choose a file, or drop one anywhere"}</b>
          <small>{file ? `${(file.size / 1_048_576).toFixed(1)} MB. Click to choose another.` : "MP3, WAV, M4A, OGG, FLAC or WebM, up to 50 MB. English only."}</small>
        </button>
        <input ref={input} type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.webm" className="sr-only" tabIndex={-1} aria-label="Audio file" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />

        <fieldset className="choice">
          <legend>Whose feelings should it look at?</legend>
          <label><input type="radio" name="who" checked={!onePerson} onChange={() => setOnePerson(false)} /><span><b>Everyone in it</b><small>Best when one person does most of the talking.</small></span></label>
          <label><input type="radio" name="who" checked={onePerson} onChange={() => setOnePerson(true)} /><span><b>One person</b><small>Needs five seconds of their voice. Everyone else is only transcribed.</small></span></label>
        </fieldset>

        <Fold open={onePerson} className="choice-fold">
          <div className="choice-more">
            <SubjectSampleRecorder sample={sample} onSample={setSample} />
            <label className="field"><span>Their name, if you like</span><input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
          </div>
        </Fold>

        <button
          type="button"
          className="btn btn-ink"
          disabled={!file || offline || (onePerson && !sample)}
          onClick={() => file && glide(() => start(file, onePerson ? { subjectSample: sample, subjectName: name } : {}))}
        >
          Analyse this recording
        </button>
        <p className="mute small">The audio is stored with your account so you can replay it. Deleting the recording deletes both.</p>
      </div>
      <BlankDrum />
      </div>
    </>
  );
}

/** Clean paper, waiting for something to draw. */
const BLANK = buildTrace({ peaks: new Array(240).fill(0), duration: 60, transcript: [] }, 7);

function BlankDrum() {
  const timeRef = useRef(0);
  return <div className="lit-room"><Drum trace={BLANK} moments={[]} timeRef={timeRef} idle /></div>;
}

/** The pen draws the recording as each stretch is analysed. */
function Progress({ job }: { job: Job }) {
  const { cancel } = useAnalysis();
  const { draft, windows, done, until } = job;
  // Clean paper until the file has been opened, then the real recording.
  const trace = useMemo(() => (windows ? buildTrace(draft) : BLANK), [windows, draft.peaks, draft.duration]);
  const moments = useMemo(() => findMoments(draft), [draft]);
  const timeRef = useRef(until);

  // Results arrive in jumps. Ease between them so the pen moves like a pen.
  useEffect(() => {
    const at = { t: timeRef.current };
    const tween = gsap.to(at, {
      t: until,
      duration: 1.1,
      ease: "power1.out",
      onUpdate: () => void (timeRef.current = at.t),
    });
    return () => void tween.kill();
  }, [until]);

  const latest = [...draft.transcript].reverse().find((t) => t.transcript.trim());
  return (
    <section className="stage">
      <div className="lit-room"><Drum trace={trace} moments={moments} timeRef={timeRef} drawing /></div>
      <div className="stage-text">
        <Swap id={windows ? "listening" : "opening"} className="stage-swap">
          <h1>{windows ? <Scribe shape="tremor" ink={["sad", "happy", "angry"]}>Listening</Scribe> : "Opening the file"}</h1>
          <p className="mute">{job.file.name}</p>
          {windows > 0 ? (
            <>
              <p className="clock">{clock(until)} <span>of {clock(draft.duration)}</span></p>
              <progress className="progress" max={windows} value={done} aria-label="Analysis progress" />
              <p className="mute">{moments.length ? <><Roll value={moments.length} /> {moments.length === 1 ? "moment" : "moments"} so far.</> : `${spoken(draft.duration)} to get through.`}</p>
              {latest && <Swap id={String(latest.timestamp)}><blockquote className="latest">{latest.transcript}</blockquote></Swap>}
            </>
          ) : <LoadingPanel title="Reading it in" description="The first one after a quiet spell can take a minute while the model wakes up." />}
        </Swap>
        <p className="mute small">You can use the rest of the app while this runs. Keep the tab open.</p>
        <button type="button" className="quiet" onClick={() => glide(cancel)}>Stop analysing</button>
      </div>
    </section>
  );
}

/**
 * Records a short sample of the one person the user wants analysed.
 *
 * A single microphone can't pull two voices out of a recording, so instead of
 * trying to separate them the backend matches each window against this one
 * profile: the subject's windows get an emotion, everyone else's get a
 * transcript only.
 */
function SubjectSampleRecorder({ sample, onSample }: { sample: Blob | null; onSample: (blob: Blob | null) => void }) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval>>();
  const cancelled = useRef(false);

  const stop = useCallback(() => {
    clearInterval(timer.current);
    setSecondsLeft(null);
    if (recorder.current?.state === "recording") recorder.current.stop();
    recorder.current = null;
  }, []);

  useEffect(() => () => {
    cancelled.current = true;
    stop();
  }, [stop]);

  const start = async () => {
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch (err) {
      setError(err instanceof DOMException && err.name === "NotAllowedError"
        ? "Microphone access was denied. Allow it in the browser to record a sample."
        : "The microphone couldn’t be used.");
      return;
    }

    cancelled.current = false;
    const chunks: Blob[] = [];
    // The backend decodes with ffmpeg, so the browser's preferred type is fine.
    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
    const next = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    recorder.current = next;
    next.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    next.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (cancelled.current) return;
      const blob = new Blob(chunks, { type: next.mimeType || "audio/webm" });
      if (blob.size) onSample(blob);
      else setError("Nothing was recorded. Try again.");
    };
    next.start();

    let left = SUBJECT_SAMPLE_SECONDS;
    setSecondsLeft(left);
    timer.current = setInterval(() => {
      left -= 1;
      setSecondsLeft(left);
      if (left <= 0) stop();
    }, 1000);
  };

  if (sample) {
    return (
      <p className="sampled"><Check size={16} aria-hidden="true" /> Voice sample ready <button type="button" className="quiet" onClick={() => onSample(null)}>Record again</button></p>
    );
  }
  return (
    <div>
      <button type="button" className="btn" onClick={() => { if (secondsLeft !== null) { cancelled.current = true; stop(); } else void start(); }}>
        {secondsLeft !== null ? <><Square size={15} aria-hidden="true" /> Recording, {secondsLeft}s left. Cancel?</> : <><Mic size={16} aria-hidden="true" /> Record five seconds of their voice</>}
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
