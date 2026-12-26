import { useSyncExternalStore } from "react";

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
  /** What they heard instead, when the label was wrong. */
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
let sessions: Session[] = [];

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
  sessions = [session, ...sessions];
  notify();
}

/**
 * Replace the store with sessions loaded from the backend. Called once on
 * sign-in; sessions created during this browser session are merged in front
 * so a just-finished recording doesn't vanish on refresh-race.
 */
export function hydrateSessions(loaded: Session[]) {
  const loadedIds = new Set(loaded.map((s) => s.id));
  const localOnly = sessions.filter((s) => !loadedIds.has(s.id));
  sessions = [...localOnly, ...loaded];
  notify();
}

export function clearSessions() {
  sessions = [];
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
  sessions = sessions.filter((s) => !doomed.has(s.id));
  notify();
}

/** Change one stored recording in place, e.g. after a note is saved. */
export function updateSession(id: string, patch: Partial<Session>) {
  sessions = sessions.map((s) => (s.id === id ? { ...s, ...patch } : s));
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
