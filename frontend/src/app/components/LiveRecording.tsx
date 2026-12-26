import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Check, Mic, Pause, Play, Square } from "lucide-react";
import { toast } from "sonner";
import { gsap } from "gsap";
import { LiveSession } from "../api/liveSession";
import { labelToEmotion, toEmotionData } from "../api/adapters";
import { useSessions } from "../contexts/SessionsContext";
import { clock, EMOTION_NAME } from "../lib/format";
import { buildTrace } from "../lib/trace";
import {
  addSession, calculateSessionSummary, PEAKS_PER_SEC, type EmotionData, type Emotion,
} from "../utils/emotionEngine";
import { hear, ripple } from "../lib/field";
import { holdMotion, reducedMotion } from "../lib/motion";
import { Drum, type DrumHandle } from "./Drum";
import { LoadingPanel } from "./LoadingPanel";
import { Fold, Swap } from "./Swap";
import { Scribe } from "./Scribe";

const KEEP_AUDIO_KEY = "emphona-keep-audio";

type LatencyKind = "microphone" | "connection" | "preview-transcript" | "preview-emotion" | "final";

/**
 * Tells everyone in the room whose turn it is.
 *
 * A single mic gives no natural feedback about when to speak: without this,
 * people interrupt because they can't tell that a pause was just read as "your
 * turn is over". It is a hint and not a gate, so nothing said is dropped.
 */
function turnText(speaking: boolean, finalising: boolean, who: string | null): [string, string] {
  if (speaking) return [`${who ?? "Someone"} is speaking`, "Wait for a pause before the next person starts."];
  if (finalising) return ["Finishing that turn", "The last sentence is being read."];
  return ["Go ahead", "Speak naturally. A short pause ends a turn."];
}

export function LiveRecording() {
  const navigate = useNavigate();
  const { health, isCheckingHealth, refreshSessions } = useSessions();
  const [isRecording, setIsRecording] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  /** Pressed start, not yet listening. Recording a voice connects too, but stays put. */
  const [isStarting, setIsStarting] = useState(false);
  const [calledUp, setCalledUp] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [latency, setLatency] = useState<Partial<Record<LatencyKind, number>>>({});
  // Endpointing state, pushed up from LiveSession's silence detector. Drives
  // the turn prompt so people know when to start and when they've finished.
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [partialTranscript, setPartialTranscript] = useState("");
  // Who the most recent completed turn belonged to. This is the honest answer
  // to "whose turn is it": the server's diarizer knows, and it is the same
  // attribution used for the subject's emotion, so it cannot disagree with it.
  const [lastSpeaker, setLastSpeaker] = useState<string | null>(null);
  const [expectedSpeakers, setExpectedSpeakers] = useState(1);
  const [enrolledSpeakers, setEnrolledSpeakers] = useState<number[]>([]);
  const [enrollingSpeaker, setEnrollingSpeaker] = useState<number | null>(null);
  const [enrollmentSeconds, setEnrollmentSeconds] = useState(0);
  // Which enrolled speaker's emotions to report. Null means "nobody picked
  // yet", which the backend treats as analyse-everyone — a sensible fallback
  // for a single-speaker session and for people who don't pick a subject.
  const [subjectIndex, setSubjectIndex] = useState<number | null>(null);
  const [subjectName, setSubjectName] = useState("");
  const [duration, setDuration] = useState(0);
  const [keepAudio, setKeepAudio] = useState(() => localStorage.getItem(KEEP_AUDIO_KEY) !== "off");
  // Loudness since the start, for the drum. Sampled on a clock, not per frame.
  const levelRef = useRef(0);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [emotionData, setEmotionData] = useState<EmotionData[]>([]);
  const [currentEmotion, setCurrentEmotion] = useState<EmotionData | null>(null);
  const windowEmotionDataRef = useRef<EmotionData[]>([]);
  const WINDOW_SECS = 5;
  const [transcript, setTranscript] = useState<{
    time: number;
    text: string;
    /** Null for anyone but the subject — they are transcribed, not analysed. */
    emotion: Emotion | null;
    /** The full reading, kept so the saved session can carry real EmotionData
     *  rather than a label that would have to be converted back. */
    data?: EmotionData;
    speaker?: string;
    speakerConfidence?: number;
    isSubject: boolean;
  }[]>([]);
  const transcriptScrollRef = useRef<HTMLDivElement>(null);

  const sessionRef = useRef<LiveSession | null>(null);
  const stopRecordingRef = useRef<(() => Promise<void>) | null>(null);
  const lastPreviewErrorRef = useRef<{ message: string; at: number } | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef<number>(0);
  const pausedTimeRef = useRef<number>(0);
  const pauseStartRef = useRef<number>(0);

  // Elapsed-time display only. Predictions arrive from the server whenever a
  // chunk completes — they are not on this clock.
  useEffect(() => {
    if (isRecording && !isPaused) {
      intervalRef.current = setInterval(() => {
        setDuration(
          Math.floor((Date.now() - startTimeRef.current - pausedTimeRef.current) / 1000),
        );
      }, 1000);
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [isRecording, isPaused]);

  useEffect(() => {
    if (!isRecording || isPaused) return;
    const id = setInterval(() => {
      const size = Math.min(100, Math.round(Math.sqrt(levelRef.current) * 100));
      setPeaks((all) => [...all, size]);
    }, 1000 / PEAKS_PER_SEC);
    return () => clearInterval(id);
  }, [isRecording, isPaused]);

  // Releases the mic and socket if the user navigates away mid-session.
  useEffect(() => () => sessionRef.current?.teardown(), []);

  // The subject picker only becomes available once everyone has enrolled —
  // which is *after* the socket was opened to do that enrollment. So the
  // subject in the auth handshake is always stale, and the choice has to be
  // pushed to the open socket instead. Fires on mount too, where setSubject
  // is a no-op because no session exists yet.
  useEffect(() => {
    sessionRef.current?.setSubject(subjectIndex, subjectName);
  }, [subjectIndex, subjectName]);

  // Auto-follow new transcript lines while recording. Skipped when the
  // transcript is empty so navigating to the page doesn't yank the scroll
  // position down on mount.
  useEffect(() => {
    if (transcript.length === 0 && !partialTranscript) return;
    const container = transcriptScrollRef.current;
    if (!container) return;
    container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
  }, [transcript, partialTranscript]);

  const buildSession = () => new LiveSession({
      onLatency: ({ kind, ms }) => setLatency((previous) => ({ ...previous, [kind]: ms })),
      onLevel: (level) => void (levelRef.current = level),
      onProcessing: (processing) => {
        setIsProcessing(processing);
        // A final turn supersedes any provisional rolling estimate. Keep the
        // preview badge visible between preview acknowledgements so it does
        // not flicker every 1.5 seconds.
        setIsPreviewing(false);
      },
      onPreview: ({ emotion, timestamp, speaker, speakerConfidence, isSubject }) => {
        setIsPreviewing(true);
        if (!emotion || !isSubject) return;
        const elapsed = Math.max(
            0,
            Math.round((timestamp * 1000 - startTimeRef.current) / 1000),
        );
        // Preview estimates update the live card only. They intentionally do
        // not enter emotionData, transcript, charts, or saved sessions.
        setCurrentEmotion(
            toEmotionData(elapsed, "", emotion, speaker, speakerConfidence),
        );
      },
      onPartialTranscript: ({ transcript: text }) => {
        if (text.trim()) setPartialTranscript(text);
      },
      onTurn: ({ speaking }) => setIsSpeaking(speaking),
      onReading: ({ transcript: text, emotion, timestamp, start, end, speaker, speakerConfidence, isSubject }) => {
        setIsPreviewing(false);
        setPartialTranscript("");
        // Prefer the position in the recorded audio: it is what replay uses.
        const elapsed = start ?? Math.max(
            0,
            Math.round((timestamp * 1000 - startTimeRef.current) / 1000),
        );
        // Backends that predate subject selection omit the flag, and those
        // sessions were single-speaker — so absent means "the subject".
        const subject = isSubject ?? true;

        // Only the subject reaches the emotion model, so a null emotion is
        // expected for everyone else rather than an error to swallow.
        let reading: EmotionData | undefined;
        if (emotion) {
          const analysed = toEmotionData(elapsed, text, emotion, speaker, speakerConfidence, end);
          reading = analysed;
          setEmotionData((prev) => [...prev, analysed]);
          ripple(analysed.dominantEmotion);

          // Rolling window average, kept in a ref rather than state — this is
          // an internal computation input, not something the UI renders
          // directly, so it doesn't need to trigger its own re-render.
          const windowStart = elapsed - WINDOW_SECS;
          const updated = [...windowEmotionDataRef.current, analysed].filter(
              (r) => r.timestamp >= windowStart,
          );
          windowEmotionDataRef.current = updated;

          if (updated.length > 0) {
            const avgFused = {happy: 0, sad: 0, angry: 0, neutral: 0};
            for (const r of updated) {
              for (const k of Object.keys(avgFused) as (keyof typeof avgFused)[]) {
                avgFused[k] += r.fused[k];
              }
            }
            for (const k of Object.keys(avgFused) as (keyof typeof avgFused)[]) {
              avgFused[k] /= updated.length;
            }
            const entries = Object.entries(avgFused) as [Emotion, number][];
            const dominant = entries.reduce((a, b) => (a[1] > b[1] ? a : b));

            setCurrentEmotion({
              timestamp: elapsed,
              fused: avgFused,
              audio: avgFused,
              text: avgFused,
              dominantEmotion: dominant[0],
              confidence: dominant[1],
              isMock: analysed.isMock,
              modalityWeights: analysed.modalityWeights,
              audioEmotion: analysed.audioEmotion,
              textEmotion: analysed.textEmotion,
              speaker: analysed.speaker,
              speakerConfidence: analysed.speakerConfidence,
            });
          }
        }

        // Whisper returns "" for silence — no point adding an empty line.
        // Everyone is added regardless of subject so the transcript is the
        // whole conversation.
        if (text.trim()) {
          setTranscript((prev) => [
            ...prev,
            {
              time: elapsed,
              text,
              emotion: emotion ? labelToEmotion(emotion.top_label) : null,
              data: reading,
              speaker,
              speakerConfidence,
              isSubject: subject,
            },
          ]);
        }

        // The turn has settled, so name whose it was — that's what the other
        // person is waiting on. Falls back to the raw label for speakers
        // without a chosen name.
        if (speaker) {
          const label = speaker.replace(/^Speaker (\d+)$/, (_, n) => {
            const idx = Number(n) - 1;
            return subjectIndex === idx && subjectName.trim()
              ? subjectName.trim()
              : `Speaker ${n}`;
          });
          setLastSpeaker(label);
        }
      },
      onError: (message) => {
        const now = Date.now();
        const previous = lastPreviewErrorRef.current;
        if (previous && previous.message === message && now - previous.at < 2000) return;
        lastPreviewErrorRef.current = { message, at: now };
        toast.error(message);
      },
      onDisconnected: (reason) => {
        toast.error(`${reason} Saving the results available in this browser.`);
        void stopRecordingRef.current?.();
      },
    }, expectedSpeakers, keepAudio);

  const connectSession = async () => {
    const existing = sessionRef.current;
    if (existing) return existing;
    const session = buildSession();
    // Must be set before start(), because the auth handshake is the socket's
    // first message and carries the subject with it.
    session.setSubject(subjectIndex, subjectName);
    await session.start();
    sessionRef.current = session;
    return session;
  };

  const handleConnectionError = (err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    if (err instanceof DOMException) {
      toast.error(
          err.name === "NotAllowedError"
              ? "Microphone access denied. Allow it in your browser settings and try again."
              : "Could not access the microphone.",
      );
    } else {
      toast.error(message);
    }
  };

  const enrollSpeaker = async (speakerIndex: number) => {
    setIsConnecting(true);
    setCalledUp(speakerIndex);
    try {
      const session = await connectSession();
      setIsConnecting(false);
      setEnrollingSpeaker(speakerIndex);
      setEnrollmentSeconds(5);
      session.beginEnrollment(speakerIndex);

      for (let remaining = 4; remaining >= 0; remaining--) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        if (sessionRef.current !== session) return;
        setEnrollmentSeconds(remaining);
      }

      await session.finishEnrollment();
      setEnrolledSpeakers((current) =>
          current.includes(speakerIndex) ? current : [...current, speakerIndex],
      );
      toast.success(`Speaker ${speakerIndex + 1} enrolled`);
    } catch (err) {
      handleConnectionError(err);
    } finally {
      setIsConnecting(false);
      setEnrollingSpeaker(null);
      setEnrollmentSeconds(0);
      setCalledUp(null);
    }
  };

  const changeExpectedSpeakers = (count: number) => {
    sessionRef.current?.teardown();
    sessionRef.current = null;
    setExpectedSpeakers(count);
    setEnrolledSpeakers([]);
    setEnrollingSpeaker(null);
    setEnrollmentSeconds(0);
    // The old subject index may not exist in the new speaker set.
    setSubjectIndex(null);
  };

  const startRecording = async () => {
    if (expectedSpeakers > 1 && enrolledSpeakers.length !== expectedSpeakers) {
      toast.error("Enroll every expected speaker before starting analysis");
      return;
    }

    setIsConnecting(true);
    setIsStarting(true);
    setEmotionData([]);
    windowEmotionDataRef.current = [];
    setTranscript([]);
    setCurrentEmotion(null);
    setDuration(0);
    setPeaks([]);

    let session: LiveSession | null = null;

    try {
      session = await connectSession();
      await session.beginAnalysis();
    } catch (err) {
      session?.teardown();
      sessionRef.current = null;
      setIsConnecting(false);
      setIsStarting(false);
      handleConnectionError(err);
      return;
    }

    startTimeRef.current = Date.now();
    pausedTimeRef.current = 0;
    setIsConnecting(false);
    setIsStarting(false);
    setIsRecording(true);
    ripple("pen");
    setIsPaused(false);
  };

  const pauseRecording = () => {
    pauseStartRef.current = Date.now();
    sessionRef.current?.setMuted(true);
    setIsPaused(true);
    levelRef.current = 0;
  };

  const resumeRecording = () => {
    pausedTimeRef.current += Date.now() - pauseStartRef.current;
    sessionRef.current?.setMuted(false);
    setIsPaused(false);
  };

  const stopRecording = async () => {
    const session = sessionRef.current;
    setIsSaving(true);
    levelRef.current = 0;

    // The server still has to process the final partial chunk, so this can
    // take a few seconds — hence the saving state on the button.
    const reportId = (await session?.stop()) ?? null;
    sessionRef.current = null;
    if (expectedSpeakers > 1) setEnrolledSpeakers([]);

    setIsRecording(false);
    setIsPaused(false);
    setIsProcessing(false);

    if (emotionData.length === 0) {
      // An empty session is discarded completely and returns to a fresh state.
      setIsSaving(false);
      setDuration(0);
      setPeaks([]);
      setEmotionData([]);
      windowEmotionDataRef.current = [];
      setTranscript([]);
      setCurrentEmotion(null);
      startTimeRef.current = 0;
      pausedTimeRef.current = 0;
      pauseStartRef.current = 0;
      toast.error("No speech was heard, so there was nothing to save");
      return;
    }

    // Mirror the saved session locally so the dashboard updates instantly.
    // Using the backend's report id keeps this row from duplicating when the
    // store is later rehydrated from /api/reports.
    const subjectSpeaker =
        subjectIndex !== null ? `Speaker ${subjectIndex + 1}` : undefined;
    const savedEmotionData = emotionData;
    const id = reportId ?? `local-${Date.now()}`;
    addSession({
      id,
      timestamp: Date.now(),
      duration,
      type: "live",
      emotionData: savedEmotionData,
      transcript: transcript.map((entry) => ({
        timestamp: entry.time,
        transcript: entry.text,
        speaker: entry.speaker ?? "Speaker 1",
        speakerConfidence: entry.speakerConfidence,
        isSubject: entry.isSubject,
        emotion: entry.data,
      })),
      subjectSpeaker,
      subjectName: subjectName.trim() || undefined,
      speakerCount: expectedSpeakers,
      peaks,
      hasAudio: Boolean(reportId) && keepAudio,
      summary: calculateSessionSummary(savedEmotionData),
    });

    if (reportId) {
      toast.success("Analysis saved");
      void refreshSessions();
    } else {
      toast.warning("Analysis complete, but it could not be saved to the server");
    }
    navigate(`/r/${id}`, { viewTransition: true });
  };
  stopRecordingRef.current = stopRecording;

  const drawn = peaks.length / PEAKS_PER_SEC;
  const trace = useMemo(
    // A minute of paper to start with, so the first words don't stretch across it.
    () => buildTrace({ peaks: [...peaks, ...new Array(Math.max(0, 60 * PEAKS_PER_SEC - peaks.length)).fill(0)], duration: Math.max(60, drawn), transcript: [] }, 6),
    [peaks, drawn],
  );
  const spans = useMemo(() => emotionData.map((l) => ({ start: l.timestamp, end: l.end ?? l.timestamp + 4, emotion: l.dominantEmotion })), [emotionData]);
  const drum = useRef<DrumHandle>(null);
  const room = useRef<HTMLDivElement>(null);
  const pen = useRef(0);
  const reach = useRef(0);
  reach.current = drawn;

  const isActive = isRecording && !isPaused;
  const needsVoices = expectedSpeakers > 1 && enrolledSpeakers.length !== expectedSpeakers;
  const offline = !isCheckingHealth && health === null;
  const busy = isConnecting || enrollingSpeaker !== null;
  const [turn, hint] = turnText(isSpeaking, isProcessing, lastSpeaker ?? (subjectName.trim() || null));

  const phase = isSaving ? "saving" : isRecording ? "recording" : isStarting ? "connecting" : "setup";

  const underWay = phase !== "setup";
  useEffect(() => {
    if (!underWay) return;
    holdMotion(true);
    return () => holdMotion(false);
  }, [underWay]);

  // Loudness arrives four times a second. The pen runs on its own clock just
  // behind it, and the light round the drum breathes with the voice.
  useEffect(() => {
    if (!isActive) return;
    let level = 0;
    const step = (_: number, delta: number) => {
      pen.current = Math.min(Math.max(pen.current + Math.min(delta, 100) / 1000, reach.current - 0.9), Math.max(0, reach.current - 0.04));
      const heard = Math.min(1, Math.sqrt(levelRef.current) * 1.15);
      level += (heard - level) * (heard > level ? 0.35 : 0.08);
      room.current?.style.setProperty("--level", level.toFixed(3));
      hear(level);
    };
    gsap.ticker.add(step);
    return () => {
      gsap.ticker.remove(step);
      room.current?.style.setProperty("--level", "0");
    };
  }, [isActive]);
  useEffect(() => {
    if (!peaks.length) pen.current = 0;
  }, [peaks.length]);

  // Pausing takes the ink down rather than freezing the picture.
  useEffect(() => {
    const handle = drum.current;
    if (!handle) return;
    const t = gsap.to(handle.pose, { ink: isPaused || phase === "saving" ? 0.32 : 1, duration: reducedMotion() ? 0 : 0.6, ease: "power2.inOut", onUpdate: handle.refresh });
    return () => void t.kill();
  }, [isPaused, phase]);

  const [title, lead]: [React.ReactNode, string] =
    phase === "setup" ? [<>Record a <Scribe ink="angry">conversation</Scribe></>, "Ask everyone in the room first. You’ll get the same review as an uploaded file."]
    : phase === "connecting" ? ["Getting ready", "Waking the model and your microphone."]
    : phase === "saving" ? ["Saving your recording", "The last turn is being read. Your review opens next."]
    : isPaused ? ["Paused", "Nothing is being recorded."]
    : [turn, hint];

  return (
    <>
      <Swap id={phase === "recording" ? `${isPaused}-${turn}` : phase} className="head-block">
        <h1>{title}</h1>
        <p className="lead" role="status">{lead}</p>
      </Swap>

      {offline && <p className="notice is-bad">The analysis service can’t be reached. Check your connection and reload the page.</p>}

      <section className="live">
        <div className={`live-drum lit-room ${isActive ? "is-live" : ""}`} ref={room}>
          <Drum handle={drum} trace={trace} moments={[]} spans={spans} tinted timeRef={pen} drawing />
        </div>

        <Swap id={phase} className="live-side">
          {phase === "setup" && (
            <>
              <fieldset className="ask">
                <legend>How many people?</legend>
                {[1, 2, 3, 4].map((count) => (
                  <button key={count} type="button" className="chip" aria-pressed={count === expectedSpeakers} disabled={busy} onClick={() => changeExpectedSpeakers(count)}>{count}</button>
                ))}
              </fieldset>

              <Fold open={expectedSpeakers > 1}>
                <div className="voices">
                  <p className="mute small">Each person reads anything aloud for five seconds, so their lines can be told apart.</p>
                  {Array.from({ length: Math.max(2, expectedSpeakers) }, (_, index) => {
                    const enrolled = enrolledSpeakers.includes(index);
                    const enrolling = enrollingSpeaker === index;
                    return (
                      <button key={index} type="button" className={`voice ${enrolling ? "is-on" : ""} ${enrolled ? "is-done" : ""}`} disabled={busy} onClick={() => void enrollSpeaker(index)}>
                        <span>Speaker {index + 1}</span>
                        <span>{enrolling ? `Speak now, ${enrollmentSeconds}s` : calledUp === index ? "Connecting" : enrolled ? <><Check size={15} aria-hidden="true" /> Ready</> : "Record voice"}</span>
                      </button>
                    );
                  })}
                </div>
              </Fold>

              {/* Only once everyone is enrolled: until then the numbers aren't stable. */}
              <Fold open={expectedSpeakers > 1 && !needsVoices}>
                <fieldset className="ask">
                  <legend>Whose feelings?</legend>
                  <button type="button" className="chip" aria-pressed={subjectIndex === null} onClick={() => setSubjectIndex(null)}>Everyone</button>
                  {Array.from({ length: expectedSpeakers }, (_, index) => (
                    <button key={index} type="button" className="chip" aria-pressed={subjectIndex === index} onClick={() => setSubjectIndex(index)}>Speaker {index + 1}</button>
                  ))}
                </fieldset>
                <Fold open={subjectIndex !== null}>
                  <label className="field"><span>Their name, if you like</span><input value={subjectName} maxLength={60} onChange={(e) => setSubjectName(e.target.value)} /></label>
                </Fold>
              </Fold>

              <label className="switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={keepAudio}
                  // The server is told when the connection opens, which is before voices are recorded.
                  disabled={busy || enrolledSpeakers.length > 0}
                  onChange={(e) => {
                    setKeepAudio(e.target.checked);
                    localStorage.setItem(KEEP_AUDIO_KEY, e.target.checked ? "on" : "off");
                  }}
                />
                <span><b>Keep the audio</b><small>{keepAudio ? "Stored with your account, so you can replay moments." : "Only the transcript and scores will be saved."}</small></span>
              </label>

              <button type="button" className="btn btn-pen btn-big" onClick={() => void startRecording()} disabled={busy || offline || isCheckingHealth || needsVoices}>
                <Mic size={17} aria-hidden="true" /> {needsVoices ? "Record every voice first" : "Start recording"}
              </button>
            </>
          )}

          {phase === "connecting" && <LoadingPanel title="Connecting" description="The first recording after a quiet spell can take a minute." />}
          {phase === "saving" && <LoadingPanel title="Finishing the last turn" description={`${clock(duration)} recorded.`} />}

          {phase === "recording" && (
            <>
              <p className={`live-clock ${isPaused ? "is-paused" : ""}`}><i aria-hidden="true" />{clock(duration)}</p>
              <div className="actions">
                <button type="button" className="btn" onClick={isPaused ? resumeRecording : pauseRecording}>
                  <span className="flip" key={String(isPaused)}>{isPaused ? <><Play size={16} aria-hidden="true" /> Resume</> : <><Pause size={16} aria-hidden="true" /> Pause</>}</span>
                </button>
                <button type="button" className="btn btn-ink" onClick={() => void stopRecording()}><Square size={15} aria-hidden="true" /> Stop and save</button>
              </div>
              <Swap id={String(currentEmotion !== null)}><NowSounds now={currentEmotion} live={isPreviewing} /></Swap>
              <Fold open={latency.final != null}>
                <details className="mute small">
                  <summary>Last turn took {((latency.final ?? 0) / 1000).toFixed(1)}s to read</summary>
                  <dl className="timings">
                    {([["Microphone", latency.microphone], ["Connection", latency.connection], ["Live words", latency["preview-transcript"]], ["Live emotion", latency["preview-emotion"]]] as const).map(([label, ms]) => (
                      <div key={label}><dt>{label}</dt><dd>{ms == null ? "Not yet" : `${Math.round(ms)} ms`}</dd></div>
                    ))}
                  </dl>
                </details>
              </Fold>
            </>
          )}
        </Swap>
      </section>

      <Fold open={phase === "recording" || phase === "saving"} className="live-said">
        <h2>What’s being said</h2>
        <div className="live-lines" ref={transcriptScrollRef}>
          {transcript.length === 0 && !partialTranscript && <p className="mute"><span /><span>Words appear here as people speak.</span></p>}
          {transcript.map((entry, i) => (
            <p key={i} className={`said-line ${entry.isSubject ? "" : "is-other"}`}>
              <time>{clock(entry.time)}</time>
              <span>
                {expectedSpeakers > 1 && entry.speaker && <b>{entry.speaker}</b>}
                <span className={entry.emotion ? "under" : undefined} style={entry.emotion ? ({ "--tone": `var(--${entry.emotion})` } as React.CSSProperties) : undefined}>{entry.text}</span>
                {entry.emotion && <span className="sr-only"> ({EMOTION_NAME[entry.emotion]})</span>}
              </span>
            </p>
          ))}
          {partialTranscript && isActive && <p className="is-other is-forming"><time>Now</time><span>{partialTranscript}</span></p>}
        </div>
      </Fold>
    </>
  );
}

/** The latest reading: what the voice and the words were each taken to mean. */
function NowSounds({ now, live }: { now: EmotionData | null; live: boolean }) {
  if (!now) return <p className="mute">The first reading comes after the first pause.</p>;
  const top = (Object.entries(now.fused) as [Emotion, number][]).reduce((a, b) => (a[1] > b[1] ? a : b));
  return (
    <div className="now" style={{ "--tone": `var(--${top[0]})` } as React.CSSProperties}>
      <p><span className="mute">{live ? "Sounds, so far," : "Sounds"}</span> <span className="under flip" key={top[0]}>{EMOTION_NAME[top[0]].toLowerCase()}</span></p>
      <dl className="signals">
        {(Object.entries(now.fused) as [Emotion, number][]).map(([e, v]) => (
          <div key={e}>
            <dt>{EMOTION_NAME[e]}</dt>
            <dd className="plain"><span className="bar" aria-hidden="true"><i style={{ width: `${v * 100}%`, background: `var(--${e})` }} /></span><span className="num">{Math.round(v * 100)}%</span></dd>
          </div>
        ))}
      </dl>
      {now.audioEmotion && now.textEmotion && now.audioEmotion.label !== now.textEmotion.label && (
        <p className="mute small">The words read as {now.textEmotion.label}, the voice as {now.audioEmotion.label}.</p>
      )}
    </div>
  );
}
