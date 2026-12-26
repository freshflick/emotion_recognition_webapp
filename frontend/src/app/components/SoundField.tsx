import { useEffect, useRef, useSyncExternalStore } from "react";
import { field, fieldOn, onFieldChange, ripple, type Tone } from "../lib/field";
import { reducedMotion } from "../lib/motion";

/** Quiet to loud. Every mark is one a seismograph or a keyboard could make. */
const MARKS = ["", ".", "·", ":", "-", "~", "=", "+", "≈"];
const CELL = { w: 13, h: 19 };
const FPS = 24;
const TONES: Tone[] = ["neutral", "happy", "sad", "angry", "pen"];

/** Blocks of words. The field thins out around them so nothing sits behind text. */
const WORDS = "h1, h2, .queue-list li, .sheet, .pager, .who, .queue-done, .lead, .facts, .notice, .live-side, .live-lines, .narrow, .stage-text, .head, .rows, .lines, .transport, .table-wrap, .picks, .print, .figure, .finding, .words, .compare, .hit-group, .setting, .form, .hero > *, .claim p, .step > *, .fair > *, .caption.is-on, .door-form, .mark p, .bench-main > .small";
const HUSH = 74;

const GRAIN = Array.from({ length: 64 }, () => Array.from({ length: 64 }, Math.random));

/**
 * The air in the room, written in characters. Rings travel out from the drum in
 * the colour of what it's hearing, and swell with the voice.
 */
export function SoundField() {
  const on = useSyncExternalStore(onFieldChange, fieldOn);
  return on ? <Field /> : null;
}

function Field() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = ref.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const still = reducedMotion();
    let W = 0;
    let H = 0;
    let dpr = 1;
    let sheet: HTMLCanvasElement | null = null;
    let strength = 1;
    let frame = 0;
    let last = 0;
    /** Eased copies, so nothing in the background ever jumps. */
    const eased = { x: field.x, y: field.y, r: field.r, energy: 0 };
    let cols = 0;
    let rows = 0;
    let looked = 0;
    /** How much of the field each cell shows, and where that is heading. */
    let room = new Float32Array(0);
    let wanted = new Float32Array(0);

    const findWords = () => {
      wanted.fill(1);
      for (const node of document.querySelectorAll(WORDS)) {
        const b = node.getBoundingClientRect();
        if (!b.width || !b.height || b.bottom < -HUSH || b.top > H + HUSH) continue;
        const x0 = Math.max(0, Math.floor((b.left - HUSH) / CELL.w));
        const x1 = Math.min(cols, Math.ceil((b.right + HUSH) / CELL.w));
        const y0 = Math.max(0, Math.floor((b.top - HUSH) / CELL.h));
        const y1 = Math.min(rows, Math.ceil((b.bottom + HUSH) / CELL.h));
        for (let r = y0; r < y1; r++) {
          const dy = Math.max(b.top - (r + 0.5) * CELL.h, 0, (r + 0.5) * CELL.h - b.bottom);
          for (let c = x0; c < x1; c++) {
            const dx = Math.max(b.left - (c + 0.5) * CELL.w, 0, (c + 0.5) * CELL.w - b.right);
            const open = Math.max(0.1, Math.min(1, (Math.hypot(dx, dy) - 10) / (HUSH - 10)));
            const i = r * cols + c;
            if (open < wanted[i]) wanted[i] = open;
          }
        }
      }
    };

    /** Every mark in every colour, drawn once and stamped from then on. */
    const print = () => {
      const css = getComputedStyle(document.documentElement);
      const dark = document.documentElement.classList.contains("dark");
      strength = dark ? 0.62 : 0.5;
      sheet = document.createElement("canvas");
      sheet.width = MARKS.length * CELL.w * dpr;
      sheet.height = TONES.length * CELL.h * dpr;
      const s = sheet.getContext("2d")!;
      s.scale(dpr, dpr);
      s.font = `500 13px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
      s.textAlign = "center";
      s.textBaseline = "middle";
      TONES.forEach((tone, row) => {
        s.fillStyle = css.getPropertyValue(`--${tone}`).trim();
        MARKS.forEach((m, col) => m && s.fillText(m, (col + 0.5) * CELL.w, (row + 0.5) * CELL.h));
      });
    };

    const draw = (now: number) => {
      if (!sheet) return;
      const t = now / 1000;
      ctx.clearRect(0, 0, W, H);
      const ox = eased.x * W;
      const oy = eased.y * H;
      const loud = eased.energy;
      const live = field.ripples.filter((r) => now - r.born < 2600);
      field.ripples = live;
      const rings = live.map((r) => ({ ...r, radius: (now - r.born) * 0.46, fade: 1 - (now - r.born) / 2600 }));
      const home = TONES.indexOf(field.tone);

      for (let row = 0; row < rows; row++) {
        const y = (row + 0.5) * CELL.h;
        for (let col = 0; col < cols; col++) {
          const x = (col + 0.5) * CELL.w;
          const cell = row * cols + col;
          room[cell] += (wanted[cell] - room[cell]) * 0.16;
          const dx = x - ox;
          const dy = (y - oy) * 1.25;
          const from = Math.sqrt(dx * dx + dy * dy) - eased.r;
          const d = Math.max(0, from);
          // Uneven like grain, so a smooth wave never sets into rows of one mark.
          const grain = GRAIN[row % 64][col % 64];
          // A slow swell across the whole room, with rings from the drum in it.
          const swell = Math.sin(x * 0.0047 + t * 0.2 + Math.sin(y * 0.0061 + t * 0.11) * 1.4) * Math.sin(y * 0.0083 - t * 0.16);
          // Nothing shows where the drum itself stands.
          const near = from < 0 ? Math.max(0, 1 + from / 70) : Math.exp(-d / (210 + loud * 480));
          // No drum on this page, no rings.
          const ring = Math.sin(d * 0.027 - t * 2.1) * near * Math.min(1, eased.r / 50) * (1.2 + loud * 1.2);
          let level = Math.max(0, swell * 0.3 - 0.05) + Math.max(0, ring) + (grain - 0.5) * 0.17;
          let tone = ring > 0.12 ? home : 0;
          for (const r of rings) {
            const gap = (Math.hypot(x - r.x, (y - r.y) * 1.25) - r.radius) / 44;
            if (gap > -2.4 && gap < 2.4) {
              const hit = Math.exp(-gap * gap) * r.fade;
              level += hit * 0.85;
              if (hit > 0.16) tone = TONES.indexOf(r.tone);
            }
          }
          level *= room[cell];
          const mark = Math.min(MARKS.length - 1, Math.floor(level * 9));
          if (mark < 1) continue;
          ctx.globalAlpha = Math.min(1, 0.12 + level * 0.95) * strength;
          ctx.drawImage(sheet, mark * CELL.w * dpr, tone * CELL.h * dpr, CELL.w * dpr, CELL.h * dpr, x - CELL.w / 2, y - CELL.h / 2, CELL.w, CELL.h);
        }
      }
      ctx.globalAlpha = 1;
    };

    const size = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = window.innerWidth;
      H = window.innerHeight;
      el.width = W * dpr;
      el.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(W / CELL.w);
      rows = Math.ceil(H / CELL.h);
      room = new Float32Array(cols * rows);
      wanted = new Float32Array(cols * rows).fill(1);
      findWords();
      room.set(wanted);
      print();
      if (still) settle();
    };

    /** Holding still: one picture, taken again only once the page has changed. */
    const settle = () => {
      Object.assign(eased, { x: field.x, y: field.y, r: field.r });
      wanted.fill(1);
      findWords();
      room.set(wanted);
      draw(9000);
    };
    let seen = "";
    const check = () => {
      let now = `${Math.round(field.x * W)} ${Math.round(field.y * H)} ${Math.round(field.r)} ${field.tone}`;
      for (const node of document.querySelectorAll(WORDS)) {
        const b = node.getBoundingClientRect();
        now += ` ${Math.round(b.left)},${Math.round(b.top)},${Math.round(b.width)},${Math.round(b.height)}`;
      }
      if (now === seen) return;
      seen = now;
      settle();
    };

    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (now - last < 1000 / FPS) return;
      last = now;
      if (now - looked > 320) {
        looked = now;
        findWords();
      }
      eased.r += (field.r - eased.r) * 0.09;
      eased.x += (field.x - eased.x) * 0.09;
      eased.y += (field.y - eased.y) * 0.09;
      eased.energy += (field.energy - eased.energy) * (field.energy > eased.energy ? 0.4 : 0.09);
      field.energy *= 0.86;
      draw(now);
    };

    const tap = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      ripple("pen", e.clientX, e.clientY);
    };
    size();
    const mo = new MutationObserver(() => {
      print();
      if (still) settle();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-accent"] });
    window.addEventListener("resize", size);
    const watch = still ? window.setInterval(check, 400) : 0;
    if (!still) {
      // requestAnimationFrame already stops in a hidden tab.
      frame = requestAnimationFrame(loop);
      window.addEventListener("pointerdown", tap, { passive: true });
    }
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(watch);
      mo.disconnect();
      window.removeEventListener("resize", size);
      window.removeEventListener("pointerdown", tap);
    };
  }, []);

  return <canvas ref={ref} className="field-bg" aria-hidden="true" />;
}
