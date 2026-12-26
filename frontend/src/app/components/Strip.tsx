import { useEffect, useMemo, useRef } from "react";
import type { Session } from "../utils/emotionEngine";
import type { Moment } from "../lib/moments";
import { buildTrace } from "../lib/trace";

/** A whole recording as one short line, with its moments in colour. */
export function Strip({ session, moments }: { session: Session; moments: Moment[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const trace = useMemo(() => buildTrace(session, 1), [session]);

  useEffect(() => {
    const el = ref.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const draw = () => {
      const { width: W, height: H } = el.getBoundingClientRect();
      if (!W) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      el.width = W * dpr;
      el.height = H * dpr;
      ctx.scale(dpr, dpr);
      const css = getComputedStyle(el);
      const step = 1.6;
      const count = Math.floor(W / step);
      const per = trace.swing.length / count;
      ctx.lineCap = "round";
      ctx.lineWidth = 1.1;
      for (let i = 0; i < count; i++) {
        let level = 0;
        for (let k = Math.floor(i * per); k < Math.max((i + 1) * per, Math.floor(i * per) + 1); k++) {
          level = Math.max(level, Math.abs(trace.swing[k] ?? 0));
        }
        const time = (i / count) * trace.duration;
        const width = trace.duration / count;
        const hit = moments.find((m) => m.start < time + width && m.end > time);
        ctx.strokeStyle = css.getPropertyValue(hit ? `--${hit.emotion}` : "--ink");
        ctx.globalAlpha = hit ? 1 : 0.38;
        const h = Math.max(0.6, level * H * 0.46);
        ctx.beginPath();
        ctx.moveTo(i * step + 0.6, H / 2 - h);
        ctx.lineTo(i * step + 0.6, H / 2 + h);
        ctx.stroke();
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [trace, moments]);

  return <canvas ref={ref} className="strip" aria-hidden="true" />;
}
