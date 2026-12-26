import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { analyzeFile } from "../api/client";
import { labelToEmotion, segmentsToEmotionData, toEmotionData, utterancesToTranscript } from "../api/adapters";
import { rememberAudio } from "../lib/player";
import { addSession, calculateSessionSummary, type Session } from "../utils/emotionEngine";
import { useAuth } from "./AuthContext";
import { useSessions } from "./SessionsContext";

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // matches the backend's limit

/** A file being analysed. Lives above the pages, so leaving one doesn't stop it. */
export interface Job {
  file: File;
  /** The recording so far. Grows as each stretch comes back. */
  draft: Session;
  windows: number;
  done: number;
  /** Seconds analysed. */
  until: number;
}

interface AnalysisContextType {
  job: Job | null;
  /** Id of the recording that finished last, for whoever is watching. */
  finished: string | null;
  start: (file: File, options?: { subjectSample?: Blob | null; subjectName?: string }) => void;
  cancel: () => void;
}

const AnalysisContext = createContext<AnalysisContextType | undefined>(undefined);

/** Why a file can't be used, or null when it can. */
export function problemWith(file: File): string | null {
  // Some browsers report an empty type for .m4a/.ogg, so fall back to the
  // extension rather than rejecting a valid file.
  if (!file.type.startsWith("audio/") && !/\.(mp3|wav|m4a|ogg|flac|webm)$/i.test(file.name)) {
    return "That isn't an audio file. MP3, WAV, M4A, OGG, FLAC and WebM all work.";
  }
  if (file.size > MAX_UPLOAD_BYTES) return "File is larger than the 50 MB limit";
  return null;
}

const emptyDraft = (file: File, subjectName?: string): Session => ({
  id: "draft",
  timestamp: Date.now(),
  duration: 0,
  type: "upload",
  filename: file.name,
  emotionData: [],
  transcript: [],
  peaks: [],
  subjectName: subjectName?.trim() || undefined,
  summary: calculateSessionSummary([]),
});

export function AnalysisProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const { refreshSessions } = useSessions();
  const [job, setJob] = useState<Job | null>(null);
  const [finished, setFinished] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setJob(null);
  }, []);

  const start = useCallback<AnalysisContextType["start"]>((file, options = {}) => {
    if (abort.current) return void toast.error("One recording is already being analysed. Wait for it to finish.");
    const problem = problemWith(file);
    if (problem) return void toast.error(problem);

    const controller = new AbortController();
    abort.current = controller;
    setFinished(null);
    setJob({ file, draft: emptyDraft(file, options.subjectName), windows: 0, done: 0, until: 0 });

    analyzeFile(file, { ...options, signal: controller.signal }, (event) => {
      if (event.type === "start") {
        setJob((j) => j && { ...j, windows: event.windows, draft: { ...j.draft, duration: event.duration_secs, peaks: event.peaks } });
      }
      if (event.type === "window") {
        const { utterance: u, emotion } = event;
        const line = emotion ? toEmotionData(u.start, u.transcript, emotion, undefined, undefined, u.end) : undefined;
        setJob((j) => j && {
          ...j,
          done: j.done + 1,
          until: u.end,
          draft: {
            ...j.draft,
            emotionData: line ? [...j.draft.emotionData, line] : j.draft.emotionData,
            transcript: [...j.draft.transcript, {
              timestamp: u.start,
              transcript: u.transcript,
              speaker: u.isSubject ? "Speaker 1" : "Other speaker",
              isSubject: u.isSubject,
              emotion: line,
            }],
          },
        });
      }
    })
      .then((result) => {
        const emotionData = segmentsToEmotionData(result.segments);
        const summary = calculateSessionSummary(emotionData);
        // Prefer the stored dominant label, so this agrees with the database
        // now and not only after a refresh.
        if (result.summary?.dominant_label) summary.dominantEmotion = labelToEmotion(result.summary.dominant_label);
        const id = result.report_id ?? `local-${Date.now()}`;
        rememberAudio(id, file);
        addSession({
          id,
          timestamp: Date.now(),
          duration: Math.round(result.duration_secs),
          type: "upload",
          filename: file.name,
          emotionData,
          transcript: result.utterances?.length ? utterancesToTranscript(result.utterances, result.segments) : [],
          peaks: result.peaks,
          hasAudio: true,
          subjectSpeaker: result.subject_speaker ?? undefined,
          subjectName: result.subject_name ?? undefined,
          speakerCount: result.speaker_count ?? 1,
          summary,
        });
        if (!emotionData.length && options.subjectSample) {
          // Reporting someone else's most confident line as theirs would be a lie.
          toast.warning("That voice wasn't found in this file, so only the transcript was kept.");
        } else if (result.report_id) {
          toast.success("Analysis complete");
          void refreshSessions();
        } else {
          toast.warning("Analysis complete, but it could not be saved to the server");
        }
        setFinished(id);
        setJob(null);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        toast.error(error instanceof Error ? error.message : "Analysis failed");
        setJob(null);
      })
      .finally(() => {
        if (abort.current === controller) abort.current = null;
      });
  }, [refreshSessions]);

  useEffect(() => {
    if (!isAuthenticated) cancel();
  }, [isAuthenticated, cancel]);

  // Closing the tab ends the upload, so ask first.
  const busy = job !== null;
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const value = useMemo(() => ({ job, finished, start, cancel }), [job, finished, start, cancel]);
  return <AnalysisContext.Provider value={value}>{children}</AnalysisContext.Provider>;
}

export function useAnalysis() {
  const ctx = useContext(AnalysisContext);
  if (!ctx) throw new Error("useAnalysis must be used within AnalysisProvider");
  return ctx;
}
