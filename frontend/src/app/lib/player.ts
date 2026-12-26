import { useCallback, useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { getReportAudio } from "../api/client";
import { PEAKS_PER_SEC, type Session } from "../utils/emotionEngine";
import { hear } from "./field";
import { audioContext } from "./sound";

/** Audio for files analysed in this tab, so replay never waits on the server. */
const local = new Map<string, string>();
export function rememberAudio(sessionId: string, file: Blob) {
  local.set(sessionId, URL.createObjectURL(file));
}

export const isSample = (session: Session) => session.id === "sample";

export type AudioState = "loading" | "ready" | "none" | "failed";

/** Start a little early: a line makes more sense with the breath before it. */
const LEAD_IN = 0.8;

export interface Player {
  /** Position in seconds, updated every frame without rendering. */
  timeRef: { current: number };
  /** The same position a few times a second, for text and highlights. */
  time: number;
  playing: boolean;
  audio: AudioState;
  url: string | null;
  rate: number;
  setRate: (rate: number) => void;
  toggle: () => void;
  pause: () => void;
  seek: (time: number) => void;
  /** Play one stretch and stop at its end. */
  playRange: (start: number, end: number) => void;
}

/**
 * The sample recording has no voice in it. A quiet hum follows its loudness
 * instead, which keeps the melody of speech and leaves out the words.
 */
class Hum {
  private osc: OscillatorNode;
  private gain: GainNode;
  private session: Session;
  constructor(session: Session) {
    this.session = session;
    const ac = audioContext();
    this.osc = ac.createOscillator();
    this.osc.type = "triangle";
    const soft = ac.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 520;
    this.gain = ac.createGain();
    this.gain.gain.value = 0;
    this.osc.connect(soft).connect(this.gain).connect(ac.destination);
    this.osc.start();
  }
  follow(time: number) {
    const ac = audioContext();
    const { peaks = [], emotionData, transcript } = this.session;
    const level = (peaks[Math.floor(time * PEAKS_PER_SEC)] ?? 0) / 100;
    const line = emotionData.find((l) => l.timestamp <= time && (l.end ?? 0) > time);
    const turn = [...transcript].reverse().find((t) => t.timestamp <= time);
    const base = turn?.isSubject === false ? 118 : 172;
    const lift = line ? 1 + line.fused.angry * 0.22 + line.fused.happy * 0.3 - line.fused.sad * 0.16 : 1;
    this.osc.frequency.setTargetAtTime(base * lift * (0.94 + level * 0.18), ac.currentTime, 0.05);
    this.gain.gain.setTargetAtTime(level > 0.08 ? 0.012 + level * 0.05 : 0, ac.currentTime, 0.04);
  }
  stop() {
    const t = audioContext().currentTime;
    this.gain.gain.setTargetAtTime(0, t, 0.03);
    this.osc.stop(t + 0.2);
  }
}

export function usePlayer(session: Session | null): Player {
  const timeRef = useRef(0);
  const stopAt = useRef(Infinity);
  const media = useRef<HTMLAudioElement | null>(null);
  const hum = useRef<Hum | null>(null);
  const rateRef = useRef(1);
  const playingRef = useRef(false);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRateState] = useState(1);
  const [audio, setAudio] = useState<AudioState>("loading");
  const [url, setUrl] = useState<string | null>(null);

  const id = session?.id;
  const sample = session ? isSample(session) : false;
  const hasAudio = Boolean(session?.hasAudio);
  const duration = session?.duration ?? 0;

  useEffect(() => {
    if (!id) return;
    timeRef.current = 0;
    setTime(0);
    setUrl(null);
    if (sample) return setAudio("ready");
    const kept = local.get(id);
    if (!kept && !hasAudio) return setAudio("none");

    let cancelled = false;
    const el = new Audio();
    el.preload = "metadata";
    media.current = el;
    setAudio("loading");
    el.oncanplay = () => !cancelled && setAudio("ready");
    el.onerror = () => !cancelled && setAudio("failed");
    void (kept ? Promise.resolve(kept) : getReportAudio(id))
      .then((src) => {
        if (cancelled) return;
        setUrl(src);
        el.src = src;
      })
      .catch(() => !cancelled && setAudio("failed"));
    return () => {
      cancelled = true;
      el.pause();
      el.removeAttribute("src");
      media.current = null;
    };
  }, [id, sample, hasAudio]);

  const pause = useCallback(() => {
    playingRef.current = false;
    media.current?.pause();
    hum.current?.stop();
    hum.current = null;
    setPlaying(false);
    setTime(timeRef.current);
  }, []);

  const start = useCallback(() => {
    if (!session) return;
    if (sample) {
      hum.current?.stop();
      hum.current = new Hum(session);
    } else {
      const el = media.current;
      if (!el?.src) return;
      el.currentTime = timeRef.current;
      el.playbackRate = rateRef.current;
      void el.play().catch(pause);
    }
    playingRef.current = true;
    setPlaying(true);
  }, [session, sample, pause]);

  const seek = useCallback((to: number) => {
    timeRef.current = Math.max(0, Math.min(to, Math.max(0, duration - 0.05)));
    stopAt.current = Infinity;
    if (media.current?.src) media.current.currentTime = timeRef.current;
    setTime(timeRef.current);
  }, [duration]);

  const playRange = useCallback((from: number, to: number) => {
    seek(Math.max(0, from - LEAD_IN));
    stopAt.current = to + 0.3;
    start();
  }, [seek, start]);

  const toggle = useCallback(() => {
    if (playingRef.current) return pause();
    stopAt.current = Infinity;
    if (timeRef.current >= duration - 0.2) seek(0);
    start();
  }, [duration, pause, seek, start]);

  const setRate = useCallback((next: number) => {
    rateRef.current = next;
    if (media.current) media.current.playbackRate = next;
    setRateState(next);
  }, []);

  useEffect(() => {
    if (!playing) return;
    let shown = 0;
    const step = (now: number, delta: number) => {
      const el = media.current;
      timeRef.current = el ? el.currentTime : timeRef.current + (Math.min(delta, 100) / 1000) * rateRef.current;
      hum.current?.follow(timeRef.current);
      hear(((session?.peaks?.[Math.floor(timeRef.current * PEAKS_PER_SEC)] ?? 0) / 100) * 0.85);
      if (now - shown > 0.12) {
        shown = now;
        setTime(timeRef.current);
      }
      if (timeRef.current >= Math.min(stopAt.current, duration - 0.05) || el?.ended) pause();
    };
    gsap.ticker.add(step);
    return () => gsap.ticker.remove(step);
  }, [playing, duration, pause, session]);

  useEffect(() => pause, [pause, id]);

  return { timeRef, time, playing, audio, url, rate, setRate, toggle, pause, seek, playRange };
}
