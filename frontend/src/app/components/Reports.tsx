import { useState } from "react";
import { Link } from "react-router";
import { Download, Trash2 } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "./ui/alert-dialog";
import { deleteReports } from "../api/client";
import { useSessions } from "../contexts/SessionsContext";
import { clock, day, EMOTION_NAME, nameOf, plural, spoken } from "../lib/format";
import { findMoments, KIND_NAME } from "../lib/moments";
import { download } from "../lib/wav";
import { removeSessions, useSessionStore } from "../utils/emotionEngine";
import { SessionLoadingIndicator } from "./SessionLoadingIndicator";
import { SessionPagination } from "./SessionPagination";
import { Scribe } from "./Scribe";

const REPORTS_PAGE_SIZE = 20;

/**
 * Whose emotions a session reports on, for the table and the exports.
 * Falls back through name, then speaker label, then a dash, so old
 * single-speaker rows aren't mislabelled as multi-party.
 */
function subjectLabelFor(session: { subjectName?: string; subjectSpeaker?: string; speakerCount?: number }): string {
  return session.subjectName?.trim() || session.subjectSpeaker || "—";
}

export function Reports() {
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [appliedRange, setAppliedRange] = useState<{ start: string; end: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [page, setPage] = useState(1);

  const sessions = useSessionStore();
  const { isLoadingSessions } = useSessions();

  // Apply date range filter
  const handleApplyFilter = () => {
    if (startDate && endDate && new Date(startDate) > new Date(endDate)) {
      toast.error("Start date cannot be after end date");
      return;
    }

    if (!startDate && !endDate) {
      setAppliedRange(null);
      setSelectedIds([]);
      setPage(1);
            return;
    }

    setAppliedRange({ start: startDate, end: endDate });
    setSelectedIds([]);
    setPage(1);
  };

  // Reset filter
  const handleResetFilter = () => {
    setStartDate("");
    setEndDate("");
    setAppliedRange(null);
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
        const start = new Date(appliedRange.start);
        start.setHours(0, 0, 0, 0);
        if (sessionDate < start) return false;
      }

      if (appliedRange.end) {
        const end = new Date(appliedRange.end);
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

  // Dynamic status display text based on calendar selection
  const getShowingText = () => {
    if (appliedRange?.start && appliedRange?.end) {
      return `${appliedRange.start} to ${appliedRange.end}`;
    }
    if (appliedRange?.start) {
      return `From ${appliedRange.start}`;
    }
    if (appliedRange?.end) {
      return `Until ${appliedRange.end}`;
    }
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
    toast.success(`Deleted ${ids.length} session${ids.length === 1 ? "" : "s"}`);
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
    // Quotes and notes are free text. A leading = or + would run as a formula
    // when the file is opened in a spreadsheet.
    const cell = (value: unknown) => `"${String(value ?? "").replace(/^(?=[=+\-@])/, "'").replace(/"/g, '""')}"`;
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
    download([header, ...rows].join("\n"), `emphona-moments-${Date.now()}.csv`, "text/csv");
    toast.success(`Exported ${plural(rows.length, "moment")}`);
  };

  // Generate PDF Report
  const generatePDFReport = () => {
    const doc = new jsPDF();
    doc.setFontSize(20);
    doc.text("Emphona Monitoring Report", 20, 20);
    doc.setFontSize(12);
    doc.text(`Range: ${getShowingText()}`, 20, 30);
    doc.text(`Items Included: ${targetExportSessions.length} sessions`, 20, 37);
    doc.text(`Generated: ${new Date().toLocaleDateString()}`, 20, 44);

    doc.setFontSize(16);
    doc.text("Summary Statistics", 20, 56);

    autoTable(doc, {
      startY: 61,
      head: [["Metric", "Value"]],
      body: [
        ["Total Sessions Exported", targetExportSessions.length.toString()],
        ["Total Duration", `${Math.round(targetExportSessions.reduce((a, b) => a + b.duration, 0) / 60)} minutes`],
        [
          "Average Confidence",
          `${(
              (targetExportSessions.reduce((a, b) => a + b.summary.averageConfidence, 0) /
                  (targetExportSessions.length || 1)) *
              100
          ).toFixed(1)}%`,
        ],
      ],
    });

    if (targetExportSessions.length > 0) {
      const sessionFinalY = (doc as any).lastAutoTable.finalY || 100;
      doc.setFontSize(16);
      doc.text("Session Details", 20, sessionFinalY + 15);

      autoTable(doc, {
        startY: sessionFinalY + 20,
        head: [["Recording", "Date", "Type", "Subject", "Duration", "Dominant Emotion", "Moments", "Confidence"]],
        body: targetExportSessions.map((s) => [
          nameOf(s), new Date(s.timestamp).toLocaleString(), s.type, subjectLabelFor(s), clock(s.duration),
          s.summary.dominantEmotion, findMoments(s).length, `${(s.summary.averageConfidence * 100).toFixed(1)}%`,
        ]),
      });
    }

    doc.save(`emotion-report-${Date.now()}.pdf`);
    toast.success(`PDF report generated (${targetExportSessions.length} sessions)`);
  };

  // Generate CSV Report
  const generateCSVReport = () => {
    let csv = "Session ID,Name,Timestamp,Type,Subject,Duration (s),Dominant Emotion,Moments,Confidence\n";
    targetExportSessions.forEach((s) => {
      // Subject names are free text typed by the user, so they can contain the
      // delimiters — quoting every field keeps commas and quotes from shifting
      // the columns instead of silently corrupting the export.
      const row = [
        s.id,
        nameOf(s),
        new Date(s.timestamp).toISOString(),
        s.type,
        subjectLabelFor(s),
        s.duration,
        s.summary.dominantEmotion,
        findMoments(s).length,
        s.summary.averageConfidence,
      ].map((value) => `"${String(value).replace(/"/g, '""')}"`);
      csv += `${row.join(",")}\n`;
    });

    download(csv, `emotion-data-${Date.now()}.csv`, "text/csv");
    toast.success(`Exported ${targetExportSessions.length} session(s) to CSV`);
  };

  const scope = isSomeSelected ? `${selectedIds.length} selected` : appliedRange ? "in these dates" : "all";
  const none = isLoadingSessions || totalSessions === 0;

  return (
    <>
      <header className="head-block">
        <h1><Scribe ink="happy">Reports</Scribe></h1>
        <p className="lead">Take your recordings and notes somewhere else, or clear out what you no longer need.</p>
      </header>

      <div className="toolbar">
        <form className="dates" onSubmit={(e) => { e.preventDefault(); handleApplyFilter(); }}>
          <label className="field"><span>From</span><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
          <label className="field"><span>To</span><input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></label>
          <button type="submit" className="btn">Filter</button>
          {appliedRange && <button type="button" className="quiet" onClick={handleResetFilter}>Clear dates</button>}
        </form>
        <div className="exports">
          <span className="mute">Export {scope}</span>
          <div className="actions">
            <button type="button" className="btn btn-ink" onClick={exportMoments} disabled={none}><Download size={16} aria-hidden="true" /> Moments and notes</button>
            <button type="button" className="btn" onClick={generatePDFReport} disabled={none}>PDF</button>
            <button type="button" className="btn" onClick={generateCSVReport} disabled={none}>CSV</button>
          </div>
        </div>
      </div>

      <SessionLoadingIndicator>
        {totalSessions === 0 ? (
          <div className="empty">
            <h2>{appliedRange ? "Nothing in these dates" : "No recordings yet"}</h2>
            <p>{appliedRange ? "Try a wider range." : "Add a file or record a conversation, and it will be listed here."}</p>
          </div>
        ) : (
          <section>
            <div className="head">
              <p className="mute">{getShowingText()}: {plural(totalSessions, "recording")}, {spoken(totalDuration)}</p>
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
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th><input type="checkbox" checked={isAllSelected} onChange={handleSelectAll} aria-label="Select all" /></th>
                    <th>Recording</th><th>Date</th><th>Type</th><th>Subject</th><th>Mostly</th><th className="n">Moments</th><th className="n">Length</th><th className="n">Confidence</th>
                  </tr>
                </thead>
                <tbody>
                  {pageSessions.map((session) => (
                    <tr key={session.id} className={selectedIds.includes(session.id) ? "is-on" : undefined}>
                      <td><input type="checkbox" checked={selectedIds.includes(session.id)} onChange={() => handleToggleSelect(session.id)} aria-label={`Select ${nameOf(session)}`} /></td>
                      <td><Link to={`/r/${session.id}`}>{nameOf(session)}</Link></td>
                      <td title={new Date(session.timestamp).toLocaleString()}>{day(session.timestamp)}</td>
                      <td>{session.type === "live" ? "Live" : "File"}</td>
                      <td>{subjectLabelFor(session)}</td>
                      <td><span className="tone"><i className="dot" style={{ background: `var(--${session.summary.dominantEmotion})` }} />{EMOTION_NAME[session.summary.dominantEmotion]}</span></td>
                      <td className="n">{findMoments(session).length}</td>
                      <td className="n">{clock(session.duration)}</td>
                      <td className="n">{(session.summary.averageConfidence * 100).toFixed(0)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <SessionPagination page={currentPage} pageSize={REPORTS_PAGE_SIZE} totalItems={filteredSessions.length} onPageChange={setPage} />
          </section>
        )}
      </SessionLoadingIndicator>
    </>
  );
}
