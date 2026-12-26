import { useEffect, useImperativeHandle, useRef, type Ref, type RefObject } from "react";
import { gsap } from "gsap";
import type { Emotion } from "../utils/emotionEngine";
import type { Moment } from "../lib/moments";
import type { Span, Trace } from "../lib/trace";
import { clock } from "../lib/format";
import { field } from "../lib/field";
import { reducedMotion } from "../lib/motion";
import { tick } from "../lib/sound";

/** How the drum is presented. Tween these freely; it redraws itself. */
export interface Pose {
  /** 0 is wrapped on the drum, 1 is laid flat. */
  flat: number;
  /** How many moments are lit, in order. Fractions fade the next one in. */
  lit: number;
  /** Strength of the ordinary trace. */
  ink: number;
  /** Where the drum stands across the canvas, 0 to 1. */
  at: number;
  /** Where the drum's paper begins and ends, down the canvas. Past 1 is cropped. */
  top: number;
  bottom: number;
  /** Drum radius in pixels. 0 fits it to the canvas. */
  radius: number;
  /** How far above the drum you're looking from. */
  tilt: number;
}

export interface DrumHandle {
  pose: Pose;
  /** Call after changing `pose`. */
  refresh: () => void;
  unroll: (to: 0 | 1, duration?: number) => gsap.core.Tween;
  /** Where a moment's flag is on the canvas right now. */
  locate: (id: string) => { x: number; y: number; front: number } | null;
}

interface Props {
  trace: Trace;
  moments: Moment[];
  /** Colours for every line. Only drawn when `tinted`. */
  spans?: Span[];
  tinted?: boolean;
  /** Read every frame, so playback never re-renders React. */
  timeRef: { current: number };
  flat?: boolean;
  /** The recording is still being made or read, so nothing exists past the pen. */
  drawing?: boolean;
  activeId?: string | null;
  onSeek?: (time: number) => void;
  onPick?: (moment: Moment) => void;
  onHover?: (moment: Moment | null, x: number, y: number) => void;
  /** Light the room from the closest moment, not only the one being played. */
  alwaysLit?: boolean;
  /** Turns by itself until touched. */
  idle?: boolean;
  /** Where the drum stands across the canvas, 0 to 1. */
  at?: number;
  /** Lay the flat paper over this element instead of filling the canvas. */
  slotRef?: RefObject<HTMLElement | null>;
  className?: string;
  handle?: Ref<DrumHandle>;
}

const TAU = Math.PI * 2;
/** Where the pen rests, a little right of centre on the drum. */
const PEN = 0.5;
const SHADES = 6;
const TONES: (Emotion | "ink")[] = ["ink", "neutral", "happy", "sad", "angry"];

type Colours = Record<Emotion | "ink" | "paper" | "edge" | "line" | "pen" | "mute" | "bg", string> & { lit: Record<Emotion, string> };

function readColours(el: Element): Colours {
  const css = getComputedStyle(el);
  const get = (name: string) => css.getPropertyValue(name).trim();
  return {
    ink: get("--ink"),
    neutral: get("--neutral"),
    happy: get("--happy"),
    sad: get("--sad"),
    angry: get("--angry"),
    paper: get("--sheet"),
    edge: get("--sheet-edge"),
    line: get("--rule"),
    pen: get("--pen"),
    mute: get("--mute"),
    bg: get("--bg"),
    lit: { neutral: get("--neutral-lit"), happy: get("--happy-lit"), sad: get("--sad-lit"), angry: get("--angry-lit") },
  };
}

/**
 * The same colour, gone. A canvas fades to "transparent" by way of black, which
 * leaves a grey smudge around every light on pale paper.
 */
const clear = (hex: string) => `${hex}00`;

/** Soot is never perfectly even, and neither is paper. */
function makeGrain(ctx: CanvasRenderingContext2D): CanvasPattern | string {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 160;
  const t = tile.getContext("2d");
  if (!t) return "transparent";
  const image = t.createImageData(160, 160);
  for (let i = 0; i < image.data.length; i += 4) {
    const light = Math.random();
    image.data[i] = image.data[i + 1] = image.data[i + 2] = light > 0.5 ? 255 : 0;
    image.data[i + 3] = Math.random() * 15;
  }
  t.putImageData(image, 0, 0);
  return ctx.createPattern(tile, "repeat") ?? "transparent";
}

const isDark = () => document.documentElement.classList.contains("dark");
/** To [-π, π). A time exactly on a row boundary belongs to the row it starts. */
const wrap = (a: number) => a - TAU * Math.floor(a / TAU + 0.5 + 1e-9);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * A recording on a seismograph drum. Turning the drum moves through time, and
 * the paper can be unrolled into a flat page of the same trace.
 */
export function Drum(props: Props) {
  const { handle, className, flat = false } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const paper = useRef<Pose>({ flat: flat ? 1 : 0, lit: Infinity, ink: 1, at: props.at ?? 0.5, top: 0.15, bottom: 0.86, radius: 0, tilt: 0.13 });
  const redraw = useRef(true);
  const locate = useRef<DrumHandle["locate"]>(() => null);

  useImperativeHandle(handle, () => ({
    pose: paper.current,
    refresh: () => void (redraw.current = true),
    locate: (id) => locate.current(id),
    unroll: (to, duration = 1.15) =>
      gsap.to(paper.current, {
        flat: to,
        duration: reducedMotion() ? 0 : duration,
        ease: "power3.inOut",
        overwrite: true,
        onUpdate: () => void (redraw.current = true),
      }),
  }));

  useEffect(() => {
    redraw.current = true;
  });

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;

    let W = 0;
    let H = 0;
    let colours = readColours(el);
    let seenTime = -1;
    let slotAt = "";
    /** Seconds per turn, and turns. Eased, so a growing recording never jumps. */
    const scale = { turn: latest.current.trace.turn, turns: latest.current.trace.turns };
    let scaledTo = latest.current.trace;
    const rescale = () => {
      const { trace: t, drawing } = latest.current;
      if (t.turn === scaledTo.turn && t.turns === scaledTo.turns) return;
      scaledTo = t;
      gsap.killTweensOf(scale);
      if (drawing && !reduced) gsap.to(scale, { turn: t.turn, turns: t.turns, duration: 1.1, ease: "power2.inOut", onUpdate: () => void (redraw.current = true) });
      else Object.assign(scale, { turn: t.turn, turns: t.turns });
    };
    let glide: gsap.core.Tween | null = null;
    let touched = false;
    let visible = true;
    const reduced = reducedMotion();
    /** The lamp. It leans towards the pointer, so the metal and paper catch it. */
    const lamp = { x: 0.38 };
    const aim = gsap.quickTo(lamp, "x", { duration: 0.9, ease: "power3.out", onUpdate: () => void (redraw.current = true) });
    const grain = makeGrain(ctx);
    let halo: Emotion | "" = "";
    /** Crossfade between the last light and the current one. */
    const glow = { from: "neutral" as Emotion, to: "neutral" as Emotion, p: 1 };
    const inLight = (paint: (colour: string, strength: number) => void) => {
      const strong = (e: Emotion) => (e === "neutral" ? 0.3 : 1);
      if (glow.p < 1) paint(colours.lit[glow.from], (1 - glow.p) * strong(glow.from));
      paint(colours.lit[glow.to], glow.p * strong(glow.to));
    };

    const slotBox = () => {
      const slot = latest.current.slotRef?.current;
      if (!slot) return { x: 0, y: 0, w: W, h: H };
      const box = slot.getBoundingClientRect();
      const own = el.getBoundingClientRect();
      return { x: box.left - own.left, y: box.top - own.top, w: box.width, h: box.height };
    };

    /** Everything that depends on size and on how far the paper is unrolled. */
    const layout = () => {
      const f = paper.current.flat;
      const k = 1 - f;
      const small = W < 560;
      const pose = paper.current;
      const fit = Math.min(W * (small ? 0.36 : 0.3), H * (pose.bottom - pose.top) * 0.65, small ? W : (W * (1 - pose.at) - 30) / 1.22);
      const R = pose.radius || fit;
      const slot = slotBox();
      const gutter = slot.w < 520 ? 38 : 50;
      const flatWidth = slot.w - gutter - 2;
      const length = mix(TAU * R, flatWidth, f);
      const tilt = R * pose.tilt * k;
      const top = mix(H * pose.top, slot.y + 12, f);
      const bottom = mix(H * pose.bottom, slot.y + slot.h - 12, f);
      const gap = (bottom - top - tilt * 0.6) / scale.turns;
      return {
        f, k, R, length, tilt, top, bottom, gap, small,
        /** Everything drawn on a large drum is drawn a little heavier. */
        weight: mix(Math.max(1, Math.min(1.9, R / 210)), 1, f),
        labels: slot.x + gutter - 10,
        bend: TAU * k,
        cx: mix(W * (small && pose.at === 0.5 ? 0.46 : pose.at), slot.x + gutter + flatWidth / 2, f),
        amp: Math.min(gap * 0.46, mix(26 * Math.max(1, R / 210), 34, f)),
      };
    };
    type Layout = ReturnType<typeof layout>;

    /** Rotation of the drum: under the pen while wrapped, squared up when flat. */
    const rotation = (l: Layout, time: number) => {
      const wrapped = TAU * (time / scale.turn) - PEN;
      const square = Math.PI + TAU * Math.round((wrapped - Math.PI) / TAU);
      return mix(wrapped, square, l.f);
    };

    const place = (l: Layout, time: number, spin: number) => {
      const u = time / scale.turn;
      const angle = wrap(TAU * u - spin);
      const bent = (angle / TAU) * l.bend;
      const x = l.bend < 0.001 ? l.cx + (angle / TAU) * l.length : l.cx + (l.length / l.bend) * Math.sin(bent);
      const front = Math.cos(bent);
      const row = mix(u, Math.min(scale.turns - 1, Math.floor(u)) + 0.5, l.f);
      const y = l.top + row * l.gap + l.tilt * front;
      return { x, y, front, angle };
    };

    const drawPaper = (l: Layout, spin: number) => {
      const steps = 40;
      const reach = Math.min(Math.PI, l.bend / 2 > Math.PI / 2 ? (Math.PI / 2 / (l.bend / 2)) * Math.PI : Math.PI);
      const edge = (i: number) => {
        const angle = mix(-reach, reach, i / steps);
        const bent = (angle / TAU) * l.bend;
        const x = l.bend < 0.001 ? l.cx + (angle / TAU) * l.length : l.cx + (l.length / l.bend) * Math.sin(bent);
        return { x, dip: l.tilt * Math.cos(bent) };
      };
      const left = edge(0).x;
      const right = edge(steps).x;
      const topY = l.top - 10 * l.k;
      const bottomY = l.bottom + 8 * l.k;

      if (l.k > 0.02) {
        // The metal ends of the drum, and the axle.
        ctx.globalAlpha = l.k;
        const dark = isDark();
        ctx.save();
        ctx.translate(l.cx, bottomY + l.tilt * 1.1);
        ctx.scale(1, 0.17);
        const shadow = ctx.createRadialGradient(0, 0, l.R * 0.6, 0, 0, l.R * 1.28);
        shadow.addColorStop(0, dark ? "rgba(0,0,0,.5)" : "rgba(40,72,58,.17)");
        shadow.addColorStop(1, dark ? "rgba(0,0,0,0)" : "rgba(40,72,58,0)");
        ctx.fillStyle = shadow;
        ctx.beginPath();
        ctx.arc(0, 0, l.R * 1.28, 0, TAU);
        ctx.fill();
        ctx.restore();

        // Light spills onto the floor from under the drum.
        inLight((colour, strength) => {
          // Never wider than the canvas, or its edge would show.
          const spread = Math.max(l.R * 1.05, Math.min(l.R * 1.75, l.cx - 2, W - l.cx - 2));
          const floor = ctx.createRadialGradient(0, 0, l.R * 0.5, 0, 0, spread);
          floor.addColorStop(0, colour);
          floor.addColorStop(1, clear(colour));
          ctx.save();
          ctx.translate(l.cx, bottomY + l.tilt * 0.9);
          ctx.scale(1, 0.15);
          ctx.globalAlpha = 0.5 * strength * l.k;
          ctx.fillStyle = floor;
          ctx.beginPath();
          ctx.arc(0, 0, spread, 0, TAU);
          ctx.fill();
          ctx.restore();
        });
        ctx.globalAlpha = l.k;

        ctx.fillStyle = colours.edge;
        ctx.beginPath();
        ctx.ellipse(l.cx, bottomY + 5, l.R, l.tilt, 0, 0, TAU);
        ctx.fill();
        ctx.fillRect(l.cx - l.R, bottomY - 4, l.R * 2, 9);
      }

      ctx.globalAlpha = 1;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const p = edge(i);
        ctx.lineTo(p.x, topY + p.dip);
      }
      for (let i = steps; i >= 0; i--) {
        const p = edge(i);
        ctx.lineTo(p.x, bottomY + p.dip);
      }
      ctx.closePath();
      ctx.fillStyle = colours.paper;
      ctx.fill();
      ctx.fillStyle = grain;
      ctx.globalAlpha = 0.5;
      ctx.fill();
      ctx.globalAlpha = 1;
      if (l.k > 0.01) {
        // Paper falls into shadow less than soot does.
        const deep = isDark() ? 1 : 0.34;
        // Shade on white paper is a cool green-grey, never plain black.
        const dim = isDark() ? "0,0,0" : "44,74,62";
        const shade = ctx.createLinearGradient(left, 0, right, 0);
        shade.addColorStop(0, `rgba(${dim},${0.66 * l.k * deep})`);
        shade.addColorStop(lamp.x - 0.17, `rgba(${dim},${0.1 * l.k * deep})`);
        shade.addColorStop(lamp.x, `rgba(255,246,228,${0.13 * l.k})`);
        shade.addColorStop(lamp.x + 0.2, `rgba(${dim},${0.08 * l.k * deep})`);
        shade.addColorStop(1, `rgba(${dim},${0.74 * l.k * deep})`);
        ctx.fillStyle = shade;
        ctx.fill();

        // The same light catches the drum's two edges.
        inLight((colour, strength) => {
          for (const side of [left, right]) {
            const inward = side === left ? 1 : -1;
            const rim = ctx.createLinearGradient(side, 0, side + inward * l.R * 0.24, 0);
            rim.addColorStop(0, colour);
            rim.addColorStop(1, clear(colour));
            ctx.globalAlpha = 0.4 * strength * l.k;
            ctx.fillStyle = rim;
            ctx.fill();
          }
        });

        ctx.globalAlpha = l.k;
        ctx.fillStyle = colours.edge;
        ctx.beginPath();
        ctx.ellipse(l.cx, topY, l.R, l.tilt, 0, 0, TAU);
        ctx.fill();
        const lid = ctx.createLinearGradient(l.cx - l.R, 0, l.cx + l.R, 0);
        lid.addColorStop(0, "rgba(255,255,255,.03)");
        lid.addColorStop(lamp.x, "rgba(255,248,235,.24)");
        lid.addColorStop(1, isDark() ? "rgba(0,0,0,.22)" : "rgba(44,74,62,.14)");
        ctx.fillStyle = lid;
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,.12)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(l.cx, topY, l.R * 0.8, l.tilt * 0.8, 0, 0, TAU);
        ctx.strokeStyle = "rgba(0,0,0,.28)";
        ctx.stroke();

        // A timing dial: sixty divisions to a turn, and a notch at each moment.
        const onLid = (angle: number, r: number): [number, number] => [l.cx + Math.sin(angle) * l.R * r, topY + Math.cos(angle) * l.tilt * r];
        ctx.strokeStyle = colours.ink;
        for (let i = 0; i < 60; i++) {
          const angle = (i / 60) * TAU - spin;
          const long = i % 5 === 0;
          ctx.globalAlpha = l.k * (long ? 0.62 : 0.26);
          ctx.lineWidth = (long ? 1.4 : 1) * l.weight;
          ctx.beginPath();
          ctx.moveTo(...onLid(angle, 0.97));
          ctx.lineTo(...onLid(angle, long ? 0.87 : 0.92));
          ctx.stroke();
        }
        const { moments } = latest.current;
        ctx.lineWidth = 4 * l.weight;
        moments.slice(0, Math.ceil(paper.current.lit)).forEach((m) => {
          if (m.start > written()) return;
          const from = TAU * (m.start / scale.turn) - spin;
          const to = TAU * (Math.min(m.end, m.start + scale.turn) / scale.turn) - spin;
          ctx.strokeStyle = colours[m.emotion];
          ctx.globalAlpha = l.k;
          ctx.beginPath();
          const steps = Math.max(2, Math.ceil(Math.abs(to - from) / 0.07));
          for (let i = 0; i <= steps; i++) ctx.lineTo(...onLid(mix(from, to, i / steps), 0.8));
          ctx.stroke();
        });
        ctx.globalAlpha = l.k;
        const axle = { w: l.R * 0.042, h: l.R * 0.15 };
        ctx.fillStyle = colours.edge;
        ctx.fillRect(l.cx - axle.w, topY - axle.h, axle.w * 2, axle.h);
        ctx.fillStyle = "rgba(255,255,255,.16)";
        ctx.fillRect(l.cx - axle.w * 0.6, topY - axle.h, axle.w * 0.45, axle.h);
        ctx.fillStyle = colours.edge;
        ctx.beginPath();
        ctx.ellipse(l.cx, topY - axle.h, axle.w, axle.w * 0.34, 0, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      return { topY, bottomY };
    };

    const drawRules = (l: Layout, spin: number, topY: number, bottomY: number) => {
      ctx.strokeStyle = colours.line;
      ctx.lineWidth = 1;
      const { trace: t } = latest.current;
      for (let i = 0; i < 6; i++) {
        const p = place(l, (i / 6) * scale.turn, spin);
        if (p.front <= 0.05) continue;
        ctx.globalAlpha = p.front * (i === 0 ? 1 : 0.6);
        ctx.beginPath();
        ctx.moveTo(p.x, topY + l.tilt * p.front);
        ctx.lineTo(p.x, bottomY + l.tilt * p.front);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (l.f > 0.5) {
        ctx.globalAlpha = (l.f - 0.5) * 2;
        ctx.fillStyle = colours.mute;
        ctx.font = `400 ${l.small ? 10.5 : 11.5}px "Hanken Grotesk Variable", system-ui, sans-serif`;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (let r = 0; r < t.turns; r++) ctx.fillText(clock(r * t.turn), l.labels, l.top + (r + 0.5) * l.gap);
        ctx.globalAlpha = 1;
      }
    };

    const drawTrace = (l: Layout, spin: number) => {
      const { trace: t, moments, spans = [], tinted, activeId } = latest.current;
      const until = written();
      const end = Math.min(t.swing.length, Math.floor(until * t.rate));
      const paths = new Map<number, Path2D>();
      const { lit, ink } = paper.current;
      const marks = moments.slice(0, Math.ceil(lit)).map((m) => ({ ...m, on: m.id === activeId }));
      let span = 0;
      let mark = 0;
      let px = 0;
      let py = 0;
      let pAngle = 9;
      let pShown = false;
      let pRow = 0;
      for (let i = 0; i < end; i++) {
        const time = i / t.rate;
        const p = place(l, time, spin);
        const shown = p.front > 0.02;
        const y = p.y + t.swing[i] * l.amp * (l.k > 0.5 ? 0.55 + 0.45 * p.front : 1);
        // Break where the row wraps round: the back of the drum, or the page edge.
        const row = l.f > 0.02 ? Math.floor(time / scale.turn) : 0;
        if (shown && pShown && row === pRow && Math.abs(p.angle - pAngle) < Math.PI) {
          while (mark < marks.length && marks[mark].end <= time) mark++;
          while (span < spans.length && spans[span].end <= time) span++;
          const inMark = marks[mark] && marks[mark].start <= time ? marks[mark] : null;
          const inSpan = tinted && spans[span] && spans[span].start <= time ? spans[span] : null;
          const tone = TONES.indexOf(inMark ? (inSpan?.emotion ?? inMark.emotion) : (inSpan?.emotion ?? "ink"));
          const shade = Math.min(SHADES - 1, Math.floor(p.front * SHADES));
          const key = tone * 100 + shade * 10 + (inMark ? (inMark.on ? 2 : 1) : 0);
          let path = paths.get(key);
          if (!path) paths.set(key, (path = new Path2D()));
          path.moveTo(px, py);
          path.lineTo(p.x, y);
        }
        px = p.x;
        py = y;
        pAngle = p.angle;
        pShown = shown;
        pRow = row;
      }
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      const quiet = marks.length > 0 && !tinted ? 0.74 : 0.9;
      const strokes = [...paths].sort((a, b) => (a[0] % 10) - (b[0] % 10));
      for (const [key, path] of strokes) {
        const level = key % 10;
        const tone = TONES[Math.floor(key / 100)];
        const alpha = (Math.floor((key % 100) / 10) + 1) / SHADES;
        ctx.strokeStyle = colours[tone];
        if (level && tone !== "neutral") {
          // A wide faint stroke under the line reads as light without a blur.
          ctx.globalAlpha = alpha * (level === 2 ? 0.2 : 0.11);
          ctx.lineWidth = (level === 2 ? 11 : 8) * l.weight;
          ctx.stroke(path);
          ctx.lineWidth = 4 * l.weight;
          ctx.stroke(path);
        }
        ctx.globalAlpha = alpha * (level ? 1 : quiet * ink);
        ctx.lineWidth = (level === 2 ? 2 : level === 1 ? 1.6 : 1) * l.weight;
        ctx.stroke(path);
      }
      ctx.globalAlpha = 1;
    };

    const written = () => (latest.current.drawing ? latest.current.timeRef.current : Infinity);

    const flagAt = (l: Layout, m: Moment, spin: number) => {
      const p = place(l, m.start, spin);
      return { ...p, y: p.y - Math.min(l.gap * 0.42, 20 * l.weight) };
    };

    const drawFlags = (l: Layout, spin: number) => {
      const { moments, activeId } = latest.current;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      moments.forEach((m, i) => {
        const shown = Math.min(1, paper.current.lit - i);
        const p = flagAt(l, m, spin);
        if (p.front < 0.12 || shown <= 0 || m.start > written()) return;
        const on = m.id === activeId;
        const r = (on ? 10 : l.small ? 7.5 : 8.5) * (0.4 + 0.6 * shown) * mix(l.weight, 1, 0.4);
        ctx.globalAlpha = Math.min(1, p.front * 1.4) * shown;
        ctx.fillStyle = colours.paper;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = colours[m.emotion];
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.fill();
        ctx.fillStyle = colours.bg;
        ctx.font = `600 ${(r * 1.18).toFixed(1)}px "Hanken Grotesk Variable", system-ui, sans-serif`;
        ctx.fillText(String(i + 1), p.x, p.y + 0.5);
      });
      ctx.globalAlpha = 1;
    };

    const drawPen = (l: Layout, spin: number, time: number) => {
      const p = place(l, Math.min(time, latest.current.trace.duration - 0.01), spin);
      const armed = l.k > 0.02;
      if (armed) {
        // The arm slides down its post as the spiral descends.
        const postX = l.cx + l.R + Math.max(20, l.R * 0.17);
        ctx.globalAlpha = l.k;
        ctx.strokeStyle = colours.edge;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(postX, l.top - 26);
        ctx.lineTo(postX, l.bottom + l.tilt + 14);
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,.13)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(postX - 1.5, l.top - 26);
        ctx.lineTo(postX - 1.5, l.bottom + l.tilt + 14);
        ctx.stroke();
        ctx.fillStyle = colours.edge;
        ctx.beginPath();
        ctx.roundRect(postX - 10, p.y - 16, 20, 24, 5);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,.16)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.strokeStyle = colours.pen;
        ctx.lineWidth = 2 * l.weight;
        ctx.beginPath();
        ctx.moveTo(postX - 8, p.y - 5);
        ctx.quadraticCurveTo(mix(p.x, postX, 0.5), p.y - 9, p.x, p.y);
        ctx.stroke();
      }
      ctx.globalAlpha = l.f;
      ctx.strokeStyle = colours.pen;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - l.gap * 0.46);
      ctx.lineTo(p.x, p.y + l.gap * 0.46);
      ctx.stroke();
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 20);
      glow.addColorStop(0, colours.pen);
      glow.addColorStop(1, clear(colours.pen));
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = glow;
      ctx.fillRect(p.x - 20, p.y - 20, 40, 40);
      ctx.globalAlpha = 1;
      ctx.fillStyle = colours.pen;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.6 * l.weight, 0, TAU);
      ctx.fill();
    };

    /** The room takes on the colour of whatever the pen is over. */
    const lightRoom = (time: number) => {
      const { spans = [], moments } = latest.current;
      const closest = latest.current.alwaysLit && moments.length
        ? moments.reduce((a, b) => (Math.abs(a.start - time) <= Math.abs(b.start - time) ? a : b)).emotion
        : undefined;
      const over = closest ?? moments.find((m) => m.start <= time && m.end > time)?.emotion ?? spans.find((x) => x.start <= time && x.end > time)?.emotion ?? "neutral";
      if (over === halo) return;
      halo = over;
      gsap.killTweensOf(glow);
      Object.assign(glow, { from: glow.to, to: over, p: 0 });
      gsap.to(glow, { p: 1, duration: reduced ? 0 : 1, ease: "sine.inOut", onUpdate: () => void (redraw.current = true) });
      if (el.parentElement) el.parentElement.dataset.halo = over;
    };

    const draw = (time: number) => {
      ctx.clearRect(0, 0, W, H);
      const l = layout();
      const spin = rotation(l, time);
      const { topY, bottomY } = drawPaper(l, spin);
      drawRules(l, spin, topY, bottomY);
      drawTrace(l, spin);
      drawPen(l, spin, time);
      drawFlags(l, spin);
      lightRoom(time);
    };

    locate.current = (id) => {
      const m = latest.current.moments.find((x) => x.id === id);
      if (!m) return null;
      const l = layout();
      const { x, y, front } = flagAt(l, m, rotation(l, latest.current.timeRef.current));
      return { x, y, front };
    };

    const crossed = (from: number, to: number) => {
      const [a, b] = from < to ? [from, to] : [to, from];
      if (latest.current.moments.some((m) => m.start > a && m.start <= b)) tick();
    };

    let told = 0;
    const frame = (now: number, delta: number) => {
      if (!visible) return;
      const { timeRef, idle, trace: t } = latest.current;
      if (idle && !touched && !reduced) {
        timeRef.current = (timeRef.current + (Math.min(delta, 50) / 1000) * (t.turn / 26)) % t.duration;
      }
      rescale();
      const box = el.getBoundingClientRect();
      if (now - told > 0.25 && box.bottom > 0 && box.top < window.innerHeight) {
        // The background hears sound coming from wherever the drum is.
        told = now;
        const l = layout();
        field.tone = (halo || "neutral") === "neutral" && latest.current.drawing ? "pen" : halo || "neutral";
        field.r = l.R * l.k + (W * 0.36) * l.f;
        field.x = (box.left + l.cx) / window.innerWidth;
        field.y = Math.min(0.95, (box.top + mix((l.top + l.bottom) / 2, H / 2, l.f)) / window.innerHeight);
      }
      if (latest.current.slotRef && paper.current.flat > 0) {
        // The window around the slot has its own animations, so keep up with it.
        const { x, y, w, h } = slotBox();
        const at = `${x | 0},${y | 0},${w | 0},${h | 0}`;
        if (at !== slotAt) redraw.current = true;
        slotAt = at;
      }
      if (!redraw.current && timeRef.current === seenTime) return;
      redraw.current = false;
      seenTime = timeRef.current;
      draw(seenTime);
    };

    const size = () => {
      const box = el.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = box.width;
      H = box.height;
      el.width = Math.round(W * dpr);
      el.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redraw.current = true;
    };

    const find = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      const x = e.clientX - box.left;
      const y = e.clientY - box.top;
      const l = layout();
      const spin = rotation(l, latest.current.timeRef.current);
      const { moments } = latest.current;
      const flag = moments
        .map((m) => ({ m, p: flagAt(l, m, spin) }))
        .find(({ m, p }) => moments.indexOf(m) < paper.current.lit && p.front > 0.12 && Math.hypot(p.x - x, p.y - y) < 16);
      return { x, y, l, moment: flag?.m ?? null };
    };

    const timeAt = (l: Layout, x: number, y: number) => {
      const { trace: t } = latest.current;
      const row = gsap.utils.clamp(0, t.turns - 1, Math.floor((y - l.top) / l.gap));
      const across = gsap.utils.clamp(0, 0.9999, (x - l.cx) / l.length + 0.5);
      return Math.min(t.duration - 0.05, (row + across) * t.turn);
    };

    let drag: { x: number; time: number; moved: boolean; speed: number; at: number } | null = null;

    const seek = (time: number, sound = true) => {
      const { timeRef, trace: t, onSeek } = latest.current;
      const next = gsap.utils.clamp(0, t.duration - 0.05, time);
      if (sound) crossed(timeRef.current, next);
      timeRef.current = next;
      onSeek?.(next);
    };

    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      touched = true;
      glide?.kill();
      const hit = find(e);
      if (hit.moment) {
        tick(1.2);
        latest.current.onPick?.(hit.moment);
        return;
      }
      if (!latest.current.onSeek && !latest.current.idle) return;
      el.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, time: latest.current.timeRef.current, moved: false, speed: 0, at: e.timeStamp };
      if (hit.l.f > 0.9) seek(timeAt(hit.l, hit.x, hit.y), false);
    };
    const move = (e: PointerEvent) => {
      const hit = find(e);
      if (!drag) {
        el.style.cursor = hit.moment ? "pointer" : hit.l.f > 0.9 ? "text" : "grab";
        latest.current.onHover?.(hit.moment, hit.x, hit.y);
        return;
      }
      if (hit.l.f > 0.9) return seek(timeAt(hit.l, hit.x, hit.y));
      el.style.cursor = "grabbing";
      const dx = e.clientX - drag.x;
      const perPixel = latest.current.trace.turn / (TAU * hit.l.R);
      const dt = Math.max(1, e.timeStamp - drag.at);
      drag.speed = mix(drag.speed, (-dx * perPixel) / dt, 0.4);
      drag.x = e.clientX;
      drag.at = e.timeStamp;
      drag.moved ||= Math.abs(dx) > 2;
      seek(latest.current.timeRef.current - dx * perPixel);
    };
    const up = () => {
      if (drag?.moved && layout().f < 0.1 && !reduced) {
        // Let it coast, and settle on a moment if one is close by.
        const from = latest.current.timeRef.current;
        const rest = from + drag.speed * 420;
        const near = latest.current.moments.find((m) => Math.abs(m.start - rest) < latest.current.trace.turn * 0.1);
        const spinTo = { t: from };
        glide = gsap.to(spinTo, { t: near?.start ?? rest, duration: 1.1, ease: "power3.out", onUpdate: () => seek(spinTo.t) });
      }
      drag = null;
      el.style.cursor = "";
    };
    const leave = () => latest.current.onHover?.(null, 0, 0);
    const shine = (e: PointerEvent) => {
      if (reduced || !visible || paper.current.flat > 0.98) return;
      const box = el.getBoundingClientRect();
      const l = layout();
      aim(gsap.utils.clamp(0.2, 0.76, (e.clientX - box.left - (l.cx - l.R)) / (l.R * 2)));
    };

    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => void (visible = e.isIntersecting));
    io.observe(el);
    const mo = new MutationObserver(() => {
      colours = readColours(el);
      redraw.current = true;
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-accent"] });
    void document.fonts.ready.then(() => void (redraw.current = true));
    gsap.ticker.add(frame);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", leave);
    window.addEventListener("pointermove", shine, { passive: true });
    return () => {
      glide?.kill();
      gsap.killTweensOf([paper.current, scale, glow, lamp]);
      field.r = 0;
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      gsap.ticker.remove(frame);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("pointerleave", leave);
      window.removeEventListener("pointermove", shine);
    };
  }, []);

  return <canvas ref={canvas} className={`drum ${className ?? ""}`} aria-hidden="true" />;
}
