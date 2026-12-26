/**
 * "How do people sound when they talk about X?"
 *
 * Looks at every analysed line in every recording, so it answers something
 * nobody could by listening to one conversation at a time.
 */
import type { Emotion, EmotionData, Session } from "../utils/emotionEngine";
import { EMOTIONS } from "./format";
import { heardAs, keyOf } from "./moments";

export interface Hit {
  session: Session;
  line: EmotionData;
  emotion: Emotion;
}

export type Mix = Record<Emotion, number>;

export interface TermInsight {
  term: string;
  count: number;
  recordings: number;
  emotion: Emotion;
  /** Share of this term's lines with that emotion, and the usual share. */
  share: number;
  usual: number;
}

const STOP = new Set(
  `a about above actually after again all also always am an and another any anything are around as ask at away back be because been before being below between both but by came can cant come comes could couldnt did didnt do does doesnt doing dont done down during each even every everything few first for from further gave get gets getting give go goes going gone gonna good got had has hasnt have havent having he hed her here hers herself hes hi him himself his how i id if ill im in into is isnt it its itself ive just keep kind know last least less let lets like little long look lot made make makes many maybe me mean might mine more most much must my myself need never next no nor not nothing now of off oh ok okay on once one only or other our ours ourselves out over own part people perhaps point pretty put quite rather really right said same saw say says see seem seems she should shouldnt since so some someone something sometimes sort still stuff such sure take tell than thank thanks that thats the their theirs them themselves then there theres these they theyd theyll theyre theyve thing things think this those though thought three through time to today told too took two um uh under until up us use used very want wanted was wasnt way we wed well went were werent weve what whats when where whether which while who why will with without wont would wouldnt yeah yes yet you youd youll your youre yours yourself youve taking against adds add asked asking told called calling call home listen write walk open first second time times work works working worked`.split(/\s+/),
);

const plain = (text: string) => text.toLowerCase().replace(/[’']/g, "");
const wordsOf = (text: string) => plain(text).match(/[a-z][a-z-]{2,}/g) ?? [];

export function allLines(sessions: Session[]): Hit[] {
  return sessions.flatMap((session) =>
    session.emotionData
      .filter((line) => line.transcript?.trim())
      .map((line) => ({ session, line, emotion: heardAs(line, session.marks?.[keyOf(line)]) })),
  );
}

export function mixOf(hits: Hit[]): Mix {
  const mix: Mix = { happy: 0, sad: 0, angry: 0, neutral: 0 };
  for (const h of hits) mix[h.emotion]++;
  for (const e of EMOTIONS) mix[e] = hits.length ? mix[e] / hits.length : 0;
  return mix;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Matches from the start of a word, so "price" also finds "prices" and "priced". */
export function matcher(query: string): RegExp | null {
  const q = plain(query).trim();
  return q ? new RegExp(`(^|[^a-z0-9])(${escape(q)}[a-z]*)`, "i") : null;
}

export function search(lines: Hit[], query: string): Hit[] {
  const re = matcher(query);
  return re ? lines.filter((h) => re.test(plain(h.line.transcript ?? ""))) : [];
}

/** Words whose lines sound unlike everything else. Needs a few uses to count. */
export function tellingWords(lines: Hit[], limit = 8): TermInsight[] {
  const usual = mixOf(lines);
  const byWord = new Map<string, Hit[]>();
  for (const hit of lines) {
    for (const word of new Set(wordsOf(hit.line.transcript ?? ""))) {
      if (STOP.has(word)) continue;
      const list = byWord.get(word);
      if (list) list.push(hit);
      else byWord.set(word, [hit]);
    }
  }
  const out: (TermInsight & { weight: number; hits: Hit[] })[] = [];
  for (const [term, hits] of byWord) {
    if (hits.length < 3) continue;
    const mix = mixOf(hits);
    for (const emotion of ["happy", "sad", "angry"] as Emotion[]) {
      const lift = mix[emotion] - usual[emotion];
      if (lift < 0.2) continue;
      out.push({
        term,
        hits,
        count: hits.length,
        recordings: new Set(hits.map((h) => h.session.id)).size,
        emotion,
        share: mix[emotion],
        usual: usual[emotion],
        // Three uses at 100% should not outrank twenty at 80%, and one person
        // repeating themselves says less than several people agreeing.
        weight: lift * Math.sqrt(hits.length) * (hits.some((h) => h.session !== hits[0].session) ? 1 : 0.6),
      });
    }
  }
  // Words from the same few sentences tell one story, so only the strongest stays.
  const picked: typeof out = [];
  for (const word of out.sort((a, b) => b.weight - a.weight)) {
    if (picked.length >= limit) break;
    const told = picked.some((p) => p.emotion === word.emotion && word.hits.filter((h) => p.hits.includes(h)).length > word.hits.length / 2);
    if (!told) picked.push(word);
  }
  return picked.map(({ hits: _, weight: __, ...word }) => word);
}
