import { useSyncExternalStore } from "react";
import { adjust, learn, strongestOf, type Answer, type Tuning } from "../lib/tune";

// Shared emotion types + the in-memory session store.
//
// Real predictions now come from the backend via ../api/ — see
// api/adapters.ts, which converts backend responses into EmotionData.
export type Emotion = "happy" | "sad" | "angry" | "neutral";

export interface EmotionData {
  timestamp: number;
  /** Where this line stops, in seconds. Absent on rows saved before it was stored. */
  end?: number;
  audio: { [key in Emotion]: number };
  text: { [key in Emotion]: number };
  fused: { [key in Emotion]: number };
  dominantEmotion: Emotion;
  confidence: number;
  transcript?: string;
  speaker?: string;
  speakerConfidence?: number;
  modalityWeights?: { audio: number; text: number };
  audioEmotion?: { label: Emotion; confidence: number };
  textEmotion?: { label: Emotion; confidence: number };
  isMock?: boolean;
}

/**
 * One thing somebody said. Unlike `EmotionData` this exists for *every*
 * speaker in a session, which is why `emotion` is optional: the emotion model
 * is only ever run on the subject, so everyone else's turns are transcript
 * only. Keeping the two concerns separate means the charts can keep consuming
 * `emotionData` unchanged while the transcript still shows the whole
 * conversation.
 */
export interface TranscriptEntry {
  timestamp: number;
  transcript: string;
  speaker: string;
  speakerConfidence?: number;
  /** False for other participants — present so the UI can dim them, and so
   *  a later reader knows the absence of emotion is deliberate. */
  isSubject: boolean;
  emotion?: EmotionData;
  /** Offset from the start of an uploaded file, in seconds. */
  offsetSecs?: number;
  /** ECAPA similarity against the subject profile, when one was enrolled. */
  matchScore?: number;
}

/** A listener's own judgement about one line. */
export interface Mark {
  note?: string;
  /** Did the label match what they heard? */
  verdict?: "right" | "wrong";
  /** What they heard. Always set by a "right" answer, and by a "wrong" one if they said. */
  heard?: Emotion;
  /** They marked this line themselves. */
  added?: boolean;
  /** They removed it from the list of moments. */
  hidden?: boolean;
}
export type Marks = Record<string, Mark>;

/** Loudness samples per second. Must match PEAKS_PER_SEC in backend/recording.py. */
export const PEAKS_PER_SEC = 4;

export interface Session {
  id: string;
  timestamp: number;
  duration: number;
  type: "live" | "upload";
  /** Original upload filename, when the session came from a file. */
  filename?: string;
  /** The subject's readings only. Charts, stats and summaries read this. */
  emotionData: EmotionData[];
  /** Everyone's turns, in order. Other participants have no `emotion`. */
  transcript: TranscriptEntry[];
  /** "Speaker 2", etc. Absent on rows saved before subjects existed. */
  subjectSpeaker?: string;
  /** Optional name the user gave the subject for this session. */
  subjectName?: string;
  /** How many distinct speakers took part. */
  speakerCount?: number;
  /** A name the user gave the recording, shown instead of the filename. */
  title?: string;
  /** Loudness of the recording, 0 to 100, at PEAKS_PER_SEC. */
  peaks?: number[];
  /** True when the server kept the audio, so moments can be replayed. */
  hasAudio?: boolean;
  /** What the listener wrote or corrected, keyed by the line's start second. */
  marks?: Marks;
  summary: {
    dominantEmotion: Emotion;
    averageConfidence: number;
    emotionDistribution: { [key in Emotion]: number };
  };
}

const EMOTIONS: Emotion[] = ["happy", "sad", "angry", "neutral"];

// ── Session store ──────────────────────────────────────────────────────────
// In-memory, and the single read point for Dashboard, Reports, Analytics and
// Profile. `hydrateSessions()` fills it from GET /api/reports at app start
// (see contexts/SessionsContext.tsx), so those pages show real persisted data
// without each having to know about the API.
let raw: Session[] = [];
/** What pages see: `raw`, corrected by what the listener's answers taught us. */
let sessions: Session[] = [];

const TUNE_KEY = "emphona-learn";
export const learningOn = () => localStorage.getItem(TUNE_KEY) !== "off";
export function setLearning(on: boolean) {
  localStorage.setItem(TUNE_KEY, on ? "on" : "off");
  retune();
  notify();
}

let tuning: Tuning = learn([]);
/** What the answers so far have taught, measured now. */
export function measureTuning(): Tuning {
  return learn(answersIn(raw));
}

function answersIn(list: Session[]): Answer[] {
  return list.flatMap((s) =>
    s.emotionData.flatMap((line) => {
      const heard = s.marks?.[String(Math.round(line.timestamp))]?.heard;
      return heard ? [{ probs: line.fused, heard }] : [];
    }),
  ).slice(0, 400);
}

function tuned(s: Session): Session {
  const { bias } = tuning;
  if (!bias || !s.emotionData.length) return s;
  const lines = new Map(s.emotionData.map((line) => {
    const fused = adjust(line.fused, bias);
    const dominantEmotion = strongestOf(fused);
    return [line, { ...line, fused, dominantEmotion, confidence: fused[dominantEmotion] }];
  }));
  const emotionData = [...lines.values()];
  return {
    ...s,
    emotionData,
    transcript: s.transcript.map((t) => (t.emotion ? { ...t, emotion: emotionData.find((l) => l.timestamp === t.emotion!.timestamp) ?? t.emotion } : t)),
    summary: calculateSessionSummary(emotionData),
  };
}

/**
 * Only when recordings load or arrive, never while someone is answering, or the
 * list would reshuffle under their hands.
 */
function retune() {
  tuning = learningOn() ? measureTuning() : learn([]);
  sessions = raw.map(tuned);
}

/** Notified whenever the store changes, so views can re-render. */
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

export function subscribeToSessions(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function addSession(session: Session) {
  // A new array rather than an in-place unshift: useSessionStore() below
  // compares snapshots by reference, so mutating would not re-render.
  raw = [session, ...raw];
  retune();
  notify();
}

/**
 * Replace the store with sessions loaded from the backend. Called once on
 * sign-in; sessions created during this browser session are merged in front
 * so a just-finished recording doesn't vanish on refresh-race.
 */
export function hydrateSessions(loaded: Session[]) {
  const loadedIds = new Set(loaded.map((s) => s.id));
  const localOnly = raw.filter((s) => !loadedIds.has(s.id));
  raw = [...localOnly, ...loaded];
  retune();
  notify();
}

export function clearSessions() {
  raw = [];
  retune();
  notify();
}

/**
 * Drop sessions by id (e.g. after the user deletes them in Reports).
 * Every page reads through useSessionStore(), so one removal updates the
 * whole app — Dashboard, Analytics, Reports, Profile — at once.
 */
export function removeSessions(ids: string[]) {
  if (ids.length === 0) return;
  const doomed = new Set(ids);
  raw = raw.filter((s) => !doomed.has(s.id));
  sessions = sessions.filter((s) => !doomed.has(s.id));
  notify();
}

/** Change one stored recording in place, e.g. after a note is saved. */
export function updateSession(id: string, patch: Partial<Session>) {
  const change = (s: Session) => (s.id === id ? { ...s, ...patch } : s);
  raw = raw.map(change);
  sessions = sessions.map(change);
  notify();
}

export function getSessions(): Session[] {
  return sessions;
}

/**
 * Subscribe a component to the store.
 *
 * Pages must use this rather than calling getSessions() during render:
 * hydrateSessions() fills the store asynchronously from GET /api/reports
 * after mount, so a bare read captures the empty pre-fetch array and never
 * updates when the real reports land.
 */
export function useSessionStore(): Session[] {
  return useSyncExternalStore(subscribeToSessions, getSessions);
}

export function getSessionById(id: string): Session | undefined {
  return sessions.find(s => s.id === id);
}

// Calculate session summary
export function calculateSessionSummary(emotionData: EmotionData[]) {
  const emotionCounts: { [key in Emotion]: number } = {
    happy: 0,
    sad: 0,
    angry: 0,
    neutral: 0,
  };

  let totalConfidence = 0;

  emotionData.forEach(data => {
    emotionCounts[data.dominantEmotion]++;
    totalConfidence += data.confidence;
  });

  // Ties go to the earliest emotion in canonical order (strict `>=`),
  // matching the backend's first-max-wins convention so a just-saved
  // session doesn't flip its headline emotion after a refresh.
  const dominantEmotion = EMOTIONS.reduce((a, b) =>
    emotionCounts[a] >= emotionCounts[b] ? a : b
  );

  const total = emotionData.length;
  const emotionDistribution: Partial<{ [key in Emotion]: number }> = {};
  EMOTIONS.forEach(emotion => {
    emotionDistribution[emotion] = total > 0 ? emotionCounts[emotion] / total : 0;
  });

  return {
    dominantEmotion,
    averageConfidence: total > 0 ? totalConfidence / total : 0,
    emotionDistribution: emotionDistribution as { [key in Emotion]: number },
  };
}
