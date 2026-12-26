import type { Emotion, Session } from "../utils/emotionEngine";

export const EMOTIONS: Emotion[] = ["happy", "sad", "angry", "neutral"];

export const EMOTION_NAME: Record<Emotion, string> = {
  happy: "Happy",
  sad: "Sad",
  angry: "Angry",
  neutral: "Neutral",
};

/** 754 -> "12:34". Hours appear only when needed. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** 754 -> "13 minutes", 72 -> "1 min 12 sec". For prose, where a clock reads oddly. */
export function spoken(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return plural(s, "second");
  if (s < 180) return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} sec` : plural(s / 60, "minute");
  const m = Math.round(s / 60);
  if (m < 90) return plural(m, "minute");
  return m % 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : plural(m / 60, "hour");
}

export function day(timestamp: number): string {
  const date = new Date(timestamp);
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const days = Math.ceil((midnight.getTime() - timestamp) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === midnight.getFullYear() ? {} : { year: "numeric" }),
  });
}

export function nameOf(session: Session): string {
  if (session.title?.trim()) return session.title.trim();
  if (session.filename) return session.filename.replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[_-]+/g, " ");
  return `Live recording, ${new Date(session.timestamp).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}
