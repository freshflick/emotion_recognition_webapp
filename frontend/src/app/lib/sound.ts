/** Two very small sounds. Both sit well under speech and can be switched off. */
const KEY = "emphona-sound";

let ctx: AudioContext | null = null;
let last = 0;

export const soundOn = () => localStorage.getItem(KEY) !== "off";
export const setSound = (on: boolean) => localStorage.setItem(KEY, on ? "on" : "off");

export function audioContext(): AudioContext {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** The pen passing a marked moment: a soft wooden tick. */
export function tick(pitch = 1) {
  if (!soundOn()) return;
  const now = performance.now();
  if (now - last < 45) return;
  last = now;
  const ac = audioContext();
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(620 * pitch, t);
  osc.frequency.exponentialRampToValueAtTime(240 * pitch, t + 0.05);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.035, t + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  osc.connect(gain).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.08);
}
