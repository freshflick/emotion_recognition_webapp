import { useId, useState } from "react";
import { Check, Download, Pause, Play, X } from "lucide-react";
import { toast } from "sonner";
import type { Emotion, Mark } from "../utils/emotionEngine";
import { clock, EMOTION_NAME, EMOTIONS } from "../lib/format";
import { KIND_NAME, type Moment } from "../lib/moments";
import { Fold } from "./Swap";
import { clip, download, fileName } from "../lib/wav";

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** One moment: what was said, why it was picked, and what you made of it. */
export function MomentCard({
  moment, number, open, playing, url, canPlay, name, mark, onOpen, onPlay, onMark,
}: {
  moment: Moment;
  number: number;
  open: boolean;
  playing: boolean;
  url: string | null;
  canPlay: boolean;
  name: string;
  mark?: Mark;
  onOpen: () => void;
  onPlay: () => void;
  onMark: (change: Partial<Mark>) => void;
}) {
  const id = useId();
  const [cutting, setCutting] = useState(false);
  const { line } = moment;
  const heard = mark?.heard ?? moment.emotion;

  const save = async () => {
    if (!url) return;
    setCutting(true);
    try {
      download(await clip(url, moment.start, moment.end), `${fileName(name)}-${clock(moment.start).replace(/:/g, "-")}.wav`);
    } catch {
      toast.error("That clip couldn't be saved. Reload the page and try again.");
    } finally {
      setCutting(false);
    }
  };

  return (
    <li data-key={moment.id} className={`moment ${open ? "is-open" : ""}`} id={`moment-${moment.id}`} style={{ "--tone": `var(--${heard})` } as React.CSSProperties}>
      <div className="moment-top">
        <button type="button" className="moment-play" onClick={onPlay} disabled={!canPlay} aria-label={playing ? "Pause" : `Play moment ${number}`}>
          {playing ? <Pause size={15} fill="currentColor" aria-hidden="true" /> : canPlay ? <Play size={15} fill="currentColor" aria-hidden="true" /> : number}
        </button>
        <button type="button" className="moment-main" onClick={onOpen} aria-expanded={open} aria-controls={id}>
          <span className="moment-meta">
            <span>{KIND_NAME[moment.kind]}</span>
            <time>{clock(moment.start)}</time>
          </span>
          <q className={`said said-${heard}`}>{moment.quote}</q>
          <span className="moment-why">{moment.because}</span>
          {!open && mark?.note && <span className="moment-note">{mark.note}</span>}
        </button>
      </div>

      <Fold open={open} id={id}>
        <div className="moment-body">
          <dl className="signals">
            {line.textEmotion && <Signal name="Words" emotion={line.textEmotion.label} value={line.textEmotion.confidence} />}
            {line.audioEmotion && <Signal name="Voice" emotion={line.audioEmotion.label} value={line.audioEmotion.confidence} />}
            <Signal name="Together" emotion={line.dominantEmotion} value={line.confidence} />
          </dl>

          <fieldset className="ask">
            <legend>Is {EMOTION_NAME[moment.emotion].toLowerCase()} what you hear?</legend>
            <button type="button" className="chip" aria-pressed={mark?.verdict === "right"} onClick={() => onMark({ verdict: mark?.verdict === "right" ? undefined : "right", heard: mark?.verdict === "right" ? undefined : moment.emotion })}>
              <Check size={14} aria-hidden="true" /> Yes
            </button>
            <button type="button" className="chip" aria-pressed={mark?.verdict === "wrong"} onClick={() => onMark({ verdict: mark?.verdict === "wrong" ? undefined : "wrong", heard: undefined })}>
              <X size={14} aria-hidden="true" /> No
            </button>
          </fieldset>
          <Fold open={mark?.verdict === "wrong"}>
            <fieldset className="ask">
              <legend>What do you hear?</legend>
              {EMOTIONS.filter((e) => e !== moment.emotion).map((e: Emotion) => (
                <button key={e} type="button" className="chip" aria-pressed={mark?.heard === e} onClick={() => onMark({ heard: mark?.heard === e ? undefined : e })}>
                  <i className="dot" style={{ background: `var(--${e})` }} /> {EMOTION_NAME[e]}
                </button>
              ))}
            </fieldset>
          </Fold>

          <label className="note">
            <span>Note</span>
            <textarea rows={2} maxLength={2000} defaultValue={mark?.note ?? ""} placeholder="What does this tell you?" onChange={(e) => onMark({ note: e.target.value })} />
          </label>

          <div className="moment-foot">
            {url && (
              <button type="button" className="quiet" onClick={() => void save()} disabled={cutting}>
                <Download size={14} aria-hidden="true" /> {cutting ? "Cutting the clip" : "Save clip"}
              </button>
            )}
            <button type="button" className="quiet" onClick={() => onMark(moment.kind === "yours" ? { added: undefined } : { hidden: true })}>
              Remove from moments
            </button>
          </div>
        </div>
      </Fold>
    </li>
  );
}

function Signal({ name, emotion, value }: { name: string; emotion: Emotion; value: number }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        <i className="dot" style={{ background: `var(--${emotion})` }} />
        {EMOTION_NAME[emotion]}
        <span className="bar" aria-hidden="true"><i style={{ width: pct(value), background: `var(--${emotion})` }} /></span>
        <span className="num">{pct(value)}</span>
      </dd>
    </div>
  );
}
