/**
 * A made-up interview, so the app can be tried without an account.
 *
 * The transcript and scores were written by hand. No person was recorded and
 * the model was not run on it, and every page that shows it says so.
 */
import {
  calculateSessionSummary,
  PEAKS_PER_SEC,
  type Emotion,
  type EmotionData,
  type Session,
  type TranscriptEntry,
} from "../utils/emotionEngine";

type Row = [at: number, who: "q" | "a", text: string, scores?: [happy: number, sad: number, angry: number], words?: Emotion, voice?: Emotion];

const ROWS: Row[] = [
  [2, "q", "Thanks for joining. Could you start by telling me how you book appointments today?"],
  [11, "a", "Sure. I run the front desk at a small clinic, so I book for about forty people a day.", [0.2, 0.05, 0.05]],
  [22, "a", "Mostly it's the phone. Some of them email, and a few just walk in and hope.", [0.24, 0.06, 0.06]],
  [34, "q", "And when did you start using the new system?"],
  [39, "a", "In March. They gave us a morning of training and then switched the old one off.", [0.1, 0.12, 0.16]],
  [51, "a", "The calendar is lovely, honestly. I can see the whole week without clicking around.", [0.71, 0.03, 0.03], "happy", "happy"],
  [63, "a", "I showed it to my sister, that's how much I like the calendar.", [0.78, 0.02, 0.02], "happy", "happy"],
  [74, "q", "What about the reminders? You mentioned those in your survey."],
  [81, "a", "The reminders are fine.", [0.06, 0.14, 0.57], "neutral", "angry"],
  [88, "q", "Fine?"],
  [91, "a", "I mean, the reminders go out. At six in the morning, but they go out.", [0.08, 0.1, 0.52], "neutral", "angry"],
  [104, "a", "So by the time I'm in, there are ten people ringing to ask what the reminders were about.", [0.05, 0.18, 0.49], "neutral", "angry"],
  [117, "q", "Can you change the time they're sent?"],
  [122, "a", "I've asked. There's a setting for the reminders, but only the manager account can see it.", [0.05, 0.2, 0.4]],
  [135, "q", "Let's go through a normal day. What happens first?"],
  [142, "a", "I open up, check the messages, and print the list for the doctors.", [0.12, 0.06, 0.05]],
  [153, "a", "Then it's phones until about eleven. After that it settles down a bit.", [0.14, 0.08, 0.04]],
  [166, "a", "Lunch is when I catch up on the notes I didn't get to finish.", [0.1, 0.16, 0.05]],
  [178, "q", "You said on the form that you keep a paper diary as well."],
  [185, "a", "Yes. I know I'm not meant to.", [0.06, 0.5, 0.06], "neutral", "sad"],
  [192, "a", "We lost a morning of bookings in April, and I was the one who had to ring everybody.", [0.03, 0.72, 0.07], "sad", "sad"],
  [205, "a", "One of them had taken the day off work to come in. She was very nice about it, which was worse.", [0.04, 0.81, 0.04], "neutral", "sad"],
  [219, "q", "That sounds hard."],
  [223, "a", "It was. So now I write it all down, and I check one against the other before I go home.", [0.06, 0.6, 0.06], "sad", "sad"],
  [237, "a", "It adds about half an hour. Nobody's asked me to, I just sleep better.", [0.12, 0.48, 0.05], "neutral", "sad"],
  [251, "q", "If you could change one thing, what would it be?"],
  [257, "a", "A way to undo. That's it, really. Just let me undo something.", [0.18, 0.2, 0.2]],
  [268, "a", "Or tell me before it deletes a thing, instead of after.", [0.08, 0.16, 0.34]],
  [279, "q", "I want to ask about price. The clinic is due to renew in June."],
  [287, "a", "That's not my decision. I think the price went up, though.", [0.06, 0.18, 0.3]],
  [297, "a", "No, it's worth it. I'd tell anyone it's worth the price.", [0.12, 0.42, 0.16], "happy", "sad"],
  [309, "q", "Would you go back to the old system?"],
  [314, "a", "No. No, I wouldn't go back.", [0.22, 0.14, 0.1]],
  [321, "a", "The old one couldn't tell you who was next. People used to queue out of the door.", [0.18, 0.1, 0.12]],
  [334, "a", "There's an older gentleman who comes on Tuesdays, and now I can have his form ready before he sits down.", [0.7, 0.05, 0.02], "neutral", "happy"],
  [348, "a", "He calls me the computer lady. I've never been called that in my life.", [0.86, 0.02, 0.02], "happy", "happy"],
  [360, "q", "That's a nice one to end on. Anything I should have asked?"],
  [367, "a", "Only whether somebody actually reads these. The last lot asked me the same questions.", [0.1, 0.2, 0.36]],
  [379, "q", "We do. I'll send you what changes because of it."],
  [385, "a", "All right. Thank you, then.", [0.34, 0.08, 0.04]],
];

const END = 392;
const LABELS: Emotion[] = ["happy", "sad", "angry", "neutral"];

const noise = (i: number) => {
  const x = Math.sin(i * 78.233 + 4.1) * 43758.5453;
  return x - Math.floor(x);
};

function scores([happy, sad, angry]: [number, number, number]): Record<Emotion, number> {
  return { happy, sad, angry, neutral: Math.max(0, 1 - happy - sad - angry) };
}

function build(): Session {
  const emotionData: EmotionData[] = [];
  const transcript: TranscriptEntry[] = [];
  const peaks = new Array(END * PEAKS_PER_SEC).fill(0).map((_, i) => Math.round(noise(i) * 4));

  ROWS.forEach(([at, who, text, given, words, voice], i) => {
    const room = (ROWS[i + 1]?.[0] ?? END) - at;
    const end = at + Math.min(room - 0.6, Math.max(1.4, text.split(" ").length / 2.3));
    const fused = given ? scores(given) : null;
    const force = !fused ? 0.42 : 0.5 + fused.angry * 0.5 + fused.happy * 0.35 - fused.sad * 0.25;
    for (let k = Math.floor(at * PEAKS_PER_SEC); k < end * PEAKS_PER_SEC; k++) {
      peaks[k] = Math.round(100 * force * (0.35 + 0.65 * noise(k * 3)));
    }
    let line: EmotionData | undefined;
    if (fused) {
      const top = LABELS.reduce((a, b) => (fused[a] >= fused[b] ? a : b));
      line = {
        timestamp: at,
        end,
        fused,
        audio: fused,
        text: fused,
        dominantEmotion: top,
        confidence: fused[top],
        transcript: text,
        speaker: "Speaker 1",
        modalityWeights: { audio: 0.62, text: 0.38 },
        audioEmotion: { label: voice ?? top, confidence: voice ? Math.max(0.55, fused[voice]) : fused[top] },
        textEmotion: { label: words ?? top, confidence: words && words !== voice ? 0.66 : fused[words ?? top] },
      };
      emotionData.push(line);
    }
    transcript.push({ timestamp: at, transcript: text, speaker: who === "q" ? "Interviewer" : "Speaker 1", isSubject: who === "a", emotion: line });
  });

  return {
    id: "sample",
    title: "Sample interview: front desk at a clinic",
    timestamp: Date.now(),
    duration: END,
    type: "upload",
    emotionData,
    transcript,
    peaks,
    subjectSpeaker: "Speaker 1",
    speakerCount: 1,
    summary: calculateSessionSummary(emotionData),
  };
}

export const SAMPLE: Session = build();
