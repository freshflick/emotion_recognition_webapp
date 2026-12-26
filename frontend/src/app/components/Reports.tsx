import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Download, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "./ui/alert-dialog";
import { deleteReports } from "../api/client";
import { useSessions } from "../contexts/SessionsContext";
import { clock, day, nameOf, plural, spoken } from "../lib/format";
import { kindsInWords, overview } from "../lib/insight";
import { findMoments, KIND_NAME, summarise } from "../lib/moments";
import { answerOf, buildReport, subjectOf } from "../lib/report";
import { download } from "../lib/wav";
import { removeSessions, useSessionStore, type Session } from "../utils/emotionEngine";
import { Ridge } from "./charts/Ridge";
import { SessionLoadingIndicator } from "./SessionLoadingIndicator";
import { SessionPagination } from "./SessionPagination";
import { Scribe } from "./Scribe";

const REPORTS_PAGE_SIZE = 12;
/** The preview shows this much; the file has everything. */
const PREVIEWED = 2;
const QUOTED = 4;

/**
 * Names, quotes and notes are free text. Quoting keeps their commas from
 * shifting columns, and a leading = or + would run as a formula in a spreadsheet.
 */
const cell = (value: unknown) => `"${String(value ?? "").replace(/^(?=[=+\-@])/, "'").replace(/"/g, '""')}"`;

/** Today, where the listener is: 2026-12-27. */
const stamp = () => new Date().toLocaleDateString("sv-SE");

export function Reports() {
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [page, setPage] = useState(1);

  const sessions = useSessionStore();
  const { isLoadingSessions } = useSessions();

  const backwards = Boolean(startDate && endDate && startDate > endDate);
  const appliedRange = !backwards && (startDate || endDate) ? { start: startDate, end: endDate } : null;
  const changeDates = (start: string, end: string) => {
    setStartDate(start);
    setEndDate(end);
    setSelectedIds([]);
    setPage(1);
  };

  // Filter sessions based on selected date range
  const filterSessions = () => {
    if (!appliedRange || (!appliedRange.start && !appliedRange.end)) {
      return sessions;
    }

    return sessions.filter((session) => {
      const sessionDate = new Date(session.timestamp);

      if (appliedRange.start) {
        const start = new Date(`${appliedRange.start}T00:00`);
        start.setHours(0, 0, 0, 0);
        if (sessionDate < start) return false;
      }

      if (appliedRange.end) {
        const end = new Date(`${appliedRange.end}T00:00`);
        end.setHours(23, 59, 59, 999);
        if (sessionDate > end) return false;
      }

      return true;
    });
  };

  const filteredSessions = filterSessions();
  const pageCount = Math.max(1, Math.ceil(filteredSessions.length / REPORTS_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageSessions = filteredSessions.slice(
    (currentPage - 1) * REPORTS_PAGE_SIZE,
    currentPage * REPORTS_PAGE_SIZE,
  );

  const dated = (iso: string) => new Date(`${iso}T00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const getShowingText = () => {
    if (appliedRange?.start && appliedRange?.end) return `${dated(appliedRange.start)} to ${dated(appliedRange.end)}`;
    if (appliedRange?.start) return `From ${dated(appliedRange.start)}`;
    if (appliedRange?.end) return `Until ${dated(appliedRange.end)}`;
    return "All time";
  };

  // Selection Logic
  const isAllSelected = filteredSessions.length > 0 && selectedIds.length === filteredSessions.length;
  const isSomeSelected = selectedIds.length > 0;

  const handleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredSessions.map((s) => s.id));
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
        prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id]
    );
  };

  // Delete the selected sessions everywhere: persisted rows go through the
  // backend, then the ids are dropped from the shared store so Dashboard,
  // Analytics, Profile and the analysis pages update immediately.
  const handleDeleteSelected = async () => {
    if (selectedIds.length === 0 || isDeleting) return;
    setIsDeleting(true);
    const ids = [...selectedIds];
    try {
      await deleteReports(ids);
    } catch (err) {
      // Still drop them locally so the UI stays usable offline — but warn
      // that persisted rows may reappear on the next reload.
      toast.warning(
        err instanceof Error
          ? `Server delete failed (${err.message}), so it was only removed here and may come back on reload`
          : "Deleting on the server failed, so it was only removed here and may come back on reload",
      );
    }
    removeSessions(ids);
    setSelectedIds([]);
    setPage(1);
    setIsDeleting(false);
    toast.success(`Deleted ${plural(ids.length, "recording")}`);
  };

  // Target sessions for export: if items are checked, export checked items; otherwise export all filtered
  const targetExportSessions = isSomeSelected
      ? filteredSessions.filter((s) => selectedIds.includes(s.id))
      : filteredSessions;

  // Calculate statistics
  const totalSessions = filteredSessions.length;
  const totalDuration = filteredSessions.reduce((sum, s) => sum + s.duration, 0);

  /** One row per marked moment, with whatever the listener added. */
  const exportMoments = () => {
    const rows = targetExportSessions.flatMap((s) =>
      findMoments(s).map((m) => {
        const mark = s.marks?.[m.id];
        return [
          nameOf(s), new Date(s.timestamp).toISOString(), clock(m.start), clock(m.end), KIND_NAME[m.kind], m.quote,
          m.emotion, m.line.textEmotion?.label, m.line.audioEmotion?.label, mark?.verdict, mark?.heard, mark?.note,
        ].map(cell).join(",");
      }),
    );
    if (!rows.length) return void toast.info("Those recordings have no moments to export");
    const header = "Recording,Recorded,Start,End,Reason,Quote,Emotion,Words,Voice,Checked,Heard instead,Note";
    download([header, ...rows].join("\n"), `emphona-moments-${stamp()}.csv`, "text/csv");
    toast.success(`Exported ${plural(rows.length, "moment")}`);
  };

  const generatePDFReport = () => {
    try {
      buildReport(targetExportSessions, getShowingText()).save(`emphona-report-${stamp()}.pdf`);
      toast.success(`Report saved, with ${plural(targetExportSessions.length, "recording")}`);
    } catch (error) {
      console.error(error);
      toast.error("The report couldn’t be made. Try with fewer recordings.");
    }
  };

  // Generate CSV Report
  const generateCSVReport = () => {
    let csv = "Session ID,Name,Timestamp,Type,Subject,Duration (s),Dominant Emotion,Moments,Confidence\n";
    targetExportSessions.forEach((s) => {
      const row = [
        s.id,
        nameOf(s),
        new Date(s.timestamp).toISOString(),
        s.type,
        subjectOf(s),
        s.duration,
        s.summary.dominantEmotion,
        findMoments(s).length,
        s.summary.averageConfidence,
      ].map(cell);
      csv += `${row.join(",")}\n`;
    });

    download(csv, `emphona-recordings-${stamp()}.csv`, "text/csv");
    toast.success(`Exported ${plural(targetExportSessions.length, "recording")}`);
  };

  const none = isLoadingSessions || totalSessions === 0;

  return (
    <>
      <header className="patterns-top">
        <h1><Scribe ink="happy">Reports</Scribe></h1>
        <div className="dates">
          <label className="field"><span>From</span><input type="date" value={startDate} max={endDate || undefined} onChange={(e) => changeDates(e.target.value, endDate)} /></label>
          <label className="field"><span>To</span><input type="date" value={endDate} min={startDate || undefined} onChange={(e) => changeDates(startDate, e.target.value)} /></label>
          {(startDate || endDate) && <button type="button" className="quiet" onClick={() => changeDates("", "")}>Clear dates</button>}
        </div>
      </header>
      {backwards && <p className="error">The first date is after the second, so all dates are shown.</p>}

      <SessionLoadingIndicator>
        {totalSessions === 0 ? (
          <div className="empty">
            <h2>{appliedRange ? "Nothing in these dates" : "No recordings yet"}</h2>
            <p>{appliedRange ? "Try a wider range." : "Add a file or record a conversation, and you can make a report from it here."}</p>
          </div>
        ) : (
          <div className="desk">
            <section aria-label="Recordings">
              <div className="picks-top">
                <label><input type="checkbox" checked={isAllSelected} onChange={handleSelectAll} /> {isSomeSelected ? `${selectedIds.length} chosen` : `All ${plural(totalSessions, "recording")}, ${spoken(totalDuration)}`}</label>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <button type="button" className="quiet is-bad" disabled={!isSomeSelected || isDeleting} style={{ visibility: isSomeSelected ? "visible" : "hidden" }}>
                      <Trash2 size={15} aria-hidden="true" /> {isDeleting ? "Deleting" : `Delete ${selectedIds.length}`}
                    </button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete {plural(selectedIds.length, "recording")}?</AlertDialogTitle>
                      <AlertDialogDescription>The audio, transcript and your notes are removed for good. This can’t be undone.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="btn">Cancel</AlertDialogCancel>
                      <AlertDialogAction className="btn btn-bad" onClick={() => void handleDeleteSelected()}>Delete</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
              <ul className="picks">
                {pageSessions.map((session) => (
                  <li key={session.id} className={selectedIds.includes(session.id) ? "is-on" : undefined}>
                    <input type="checkbox" checked={selectedIds.includes(session.id)} onChange={() => handleToggleSelect(session.id)} aria-label={`Choose ${nameOf(session)}`} />
                    <Link viewTransition to={`/r/${session.id}`}>
                      <span className="pick-name"><b>{nameOf(session)}</b><small title={new Date(session.timestamp).toLocaleString()}>{day(session.timestamp)}, {clock(session.duration)}{subjectOf(session) && `, ${subjectOf(session)}`}</small></span>
                      <Ridge session={session} height={34} quiet />
                      <span className="pick-n">{plural(findMoments(session).length, "moment")}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <SessionPagination page={currentPage} pageSize={REPORTS_PAGE_SIZE} totalItems={filteredSessions.length} onPageChange={setPage} />
            </section>

            <aside className="desk-side" aria-label="Your report">
              <div className="desk-does">
                <button type="button" className="btn btn-ink" onClick={generatePDFReport} disabled={none}><Download size={16} aria-hidden="true" /> Save as PDF</button>
                <button type="button" className="btn" onClick={exportMoments} disabled={none}>Moments CSV</button>
                <button type="button" className="btn" onClick={generateCSVReport} disabled={none}>Recordings CSV</button>
              </div>
              <Paper sessions={targetExportSessions} range={getShowingText()} />
            </aside>
          </div>
        )}
      </SessionLoadingIndicator>
    </>
  );
}

/** The first page of the report, kept in step with what's chosen. */
function Paper({ sessions, range }: { sessions: Session[]; range: string }) {
  const all = useMemo(() => overview(sessions), [sessions]);
  const rest = sessions.length - PREVIEWED;
  return (
    <article className="print">
      <p className="print-top"><span>Emphona listening report</span><span>{range}</span></p>
      <h2>{all.moments.length ? `${spoken(all.listen)} worth hearing, out of ${spoken(all.duration)}` : `Nothing stood out in ${spoken(all.duration)}`}</h2>
      {all.moments.length > 0 && <p className="mute">{plural(all.moments.length, "moment")} in {plural(sessions.length, "recording")}: {kindsInWords(all.kinds)}.</p>}
      {sessions.slice(0, PREVIEWED).map((s) => {
        const moments = findMoments(s);
        return (
          <section key={s.id}>
            <h3>{nameOf(s)}</h3>
            <p className="mute">{summarise(s, moments)}</p>
            <Ridge session={s} height={66} />
            <ol>
              {moments.slice(0, QUOTED).map((m) => (
                <li key={m.id} style={{ "--tone": `var(--${m.emotion})` } as React.CSSProperties}>
                  <time>{clock(m.start)}</time>
                  <span><q>{m.quote}</q><small>{m.because}{answerOf(s, m) && ` ${answerOf(s, m)}.`}</small>{s.marks?.[m.id]?.note && <small className="print-note">{s.marks[m.id].note}</small>}</span>
                </li>
              ))}
            </ol>
            {moments.length > QUOTED && <p className="mute small">{moments.length - QUOTED} more in the file</p>}
          </section>
        );
      })}
      {rest > 0 && <p className="print-rest">And {plural(rest, "more recording", "more recordings")} in the file</p>}
    </article>
  );
}
