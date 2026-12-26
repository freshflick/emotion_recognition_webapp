/** The printed report: what to listen to, where it sits, and what was noted. */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { Emotion, Session } from "../utils/emotionEngine";
import { clock, EMOTION_NAME, nameOf, plural, spoken } from "./format";
import { curveOf, kindsInWords, overview } from "./insight";
import { findMoments, KIND_NAME, summarise, type Moment } from "./moments";

type RGB = [number, number, number];
const INK: RGB = [23, 32, 29];
const MUTE: RGB = [86, 97, 92];
const RULE: RGB = [214, 221, 216];
const TONE: Record<Emotion, RGB> = { happy: [168, 112, 10], sad: [42, 98, 184], angry: [196, 55, 42], neutral: [122, 133, 127] };
const M = 18;
const pale = (c: RGB): RGB => c.map((v) => Math.round(v + (255 - v) * 0.78)) as RGB;

/** Whose emotions a recording reports on. */
export const subjectOf = (s: Session) => s.subjectName?.trim() || s.subjectSpeaker || "";

/** What the listener said about a moment, in a few words. */
export function answerOf(s: Session, m: Moment): string {
  const mark = s.marks?.[m.id];
  if (!mark?.verdict) return "";
  if (mark.verdict === "right") return "Agreed";
  return mark.heard ? `Heard ${mark.heard}` : "Disagreed";
}

export function buildReport(sessions: Session[], range: string): jsPDF {
  const doc = new jsPDF();
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const wide = W - M * 2;
  let y = M + 4;

  const write = (text: string, size: number, color: RGB, { bold = false, gap = 1.3, x = M, width = wide } = {}) => {
    doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size).setTextColor(...color);
    const lines = doc.splitTextToSize(text, width) as string[];
    const step = size * 0.3528 * gap;
    for (const line of lines) {
      doc.text(line, x, y);
      y += step;
    }
  };
  const room = (needed: number) => {
    if (y + needed <= H - 20) return;
    doc.addPage();
    y = M + 4;
  };

  const all = overview(sessions);
  write("Emphona listening report", 10, MUTE);
  y += 6;
  write(all.moments.length ? `${spoken(all.listen)} worth hearing, out of ${spoken(all.duration)}` : `Nothing stood out in ${spoken(all.duration)}`, 23, INK, { bold: true, gap: 1.15 });
  y += 1;
  if (all.moments.length) write(`${plural(all.moments.length, "moment")} in ${plural(sessions.length, "recording")}: ${kindsInWords(all.kinds)}.`, 10.5, MUTE);
  write(`${range}. Made ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}.`, 10.5, MUTE);
  if (sessions.some((s) => s.emotionData.some((l) => l.isMock))) write("Includes test recordings whose emotions are random placeholders.", 10.5, TONE.angry);

  for (const s of sessions) {
    const moments = findMoments(s);
    y += 9;
    room(moments.length ? 78 : 58);
    if (y > M + 4) doc.setDrawColor(...RULE).setLineWidth(0.3).line(M, y - 5, W - M, y - 5);
    y += 3;
    write(nameOf(s), 14, INK, { bold: true, width: wide });
    write([new Date(s.timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }), spoken(s.duration), subjectOf(s)].filter(Boolean).join(", "), 9.5, MUTE);
    y += 1;
    write(summarise(s, moments), 10.5, INK);

    const curve = curveOf(s, 180);
    if (curve.length) {
      const tall = 22;
      const base = y + tall + 2;
      const step = wide / (curve.length - 1);
      const toneAt = (i: number) => TONE[curve[i].height < 0.3 ? "neutral" : curve[i].tone];
      const xAt = (i: number) => M + i * step;
      const yAt = (i: number) => base - curve[i].height * tall;
      // One shape for each stretch of the same colour, so no seams show.
      for (let from = 0; from < curve.length - 1; ) {
        let to = from + 1;
        while (to < curve.length - 1 && toneAt(to) === toneAt(from)) to++;
        const along = Array.from({ length: to - from }, (_, k) => [step, yAt(from + k + 1) - yAt(from + k)]);
        doc.setFillColor(...pale(toneAt(from))).lines([...along, [0, base - yAt(to)], [xAt(from) - xAt(to), 0]], xAt(from), yAt(from), [1, 1], "F", true);
        doc.setDrawColor(...toneAt(from)).setLineWidth(0.5).setLineCap("round").setLineJoin("round").lines(along, xAt(from), yAt(from));
        from = to;
      }
      doc.setDrawColor(...RULE).setLineWidth(0.3).line(M, base, W - M, base);
      moments.forEach((m, i) => {
        const at = m.start / Math.max(1, s.duration);
        const x = M + at * wide;
        const top = base - curve[Math.round(at * (curve.length - 1))].height * tall;
        doc.setFillColor(...TONE[m.emotion]).setDrawColor(255, 255, 255).setLineWidth(0.5).circle(x, top, 2.3, "FD");
        doc.setFont("helvetica", "bold").setFontSize(7).setTextColor(255, 255, 255).text(String(i + 1), x, top + 0.9, { align: "center" });
      });
      doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...MUTE);
      doc.text("0:00", M, base + 4).text(clock(s.duration), W - M, base + 4, { align: "right" });
      y = base + 8;
    }

    if (moments.length) {
      autoTable(doc, {
        startY: y,
        margin: { left: M, right: M, top: M, bottom: 20 },
        theme: "plain",
        rowPageBreak: "avoid",
        styles: { font: "helvetica", fontSize: 9, textColor: INK, cellPadding: { top: 2, bottom: 2, left: 0, right: 4 }, lineColor: RULE },
        headStyles: { textColor: MUTE, fontStyle: "normal", fontSize: 8, lineWidth: { bottom: 0.3 } },
        bodyStyles: { lineWidth: { bottom: 0.15 } },
        columnStyles: { 0: { cellWidth: 8, fontStyle: "bold" }, 1: { cellWidth: 14 }, 3: { cellWidth: 46, textColor: MUTE }, 4: { cellWidth: 30 } },
        head: [["", "Time", "What was said", "Why it’s here", "Your answer"]],
        body: moments.map((m, i) => {
          const note = s.marks?.[m.id]?.note;
          return [String(i + 1), clock(m.start), `“${m.quote}”${note ? `\nNote: ${note}` : ""}`, `${KIND_NAME[m.kind]}. ${m.because}`, answerOf(s, m) || "Not checked"];
        }),
        didParseCell: ({ section, column, row, cell }) => {
          if (section === "body" && column.index === 0) cell.styles.textColor = TONE[moments[row.index].emotion];
        },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    }
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p).setFont("helvetica", "normal").setFontSize(8).setTextColor(...MUTE);
    doc.text(`Height shows distance from neutral. Colours: ${(["happy", "sad", "angry"] as Emotion[]).map((e) => `${EMOTION_NAME[e].toLowerCase()} ${{ happy: "amber", sad: "blue", angry: "red", neutral: "" }[e]}`).join(", ")}. A model’s reading, not a fact.`, M, H - 10);
    doc.text(`${p} of ${pages}`, W - M, H - 10, { align: "right" });
  }
  return doc;
}
