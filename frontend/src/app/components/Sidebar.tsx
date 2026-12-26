import { useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router";
import { ChartNoAxesColumn, FileText, House, Mic, PanelLeft, Search, TextSearch, Upload } from "lucide-react";
import { useAnalysis } from "../contexts/AnalysisContext";
import { clock, nameOf } from "../lib/format";
import { findMoments } from "../lib/moments";
import { waiting } from "../lib/queue";
import { useSessionStore, type Session } from "../utils/emotionEngine";
import { Account } from "./Account";

const COLLAPSED_KEY = "sidebar-collapsed";
const RECENT = 9;

/** Adding, searching and every recent recording, always one click away. */
export function Sidebar({ onSearch }: { onSearch: () => void }) {
  const { pathname } = useLocation();
  const { job } = useAnalysis();
  const sessions = useSessionStore();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === "true");
  const left = useMemo(() => waiting(sessions).length, [sessions]);

  const toggle = () => {
    localStorage.setItem(COLLAPSED_KEY, String(!collapsed));
    setCollapsed(!collapsed);
  };
  const progress = job ? (job.windows ? job.done / job.windows : 0.02) : null;
  const tip = (label: string) => (collapsed ? { title: label, "aria-label": label } : {});

  return (
    <aside className={`side ${collapsed ? "is-thin" : ""}`}>
      <div className="side-top">
        <NavLink to="/" className="word" aria-label="Emphona home">{collapsed ? "E" : "Emphona"}</NavLink>
        <button type="button" className="icon-btn" onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed}><PanelLeft size={18} aria-hidden="true" /></button>
      </div>

      <div className="side-new">
        <NavLink to="/upload" className="btn btn-ink" {...tip("Add a file")}><Upload size={16} aria-hidden="true" /> <span>Add a file</span></NavLink>
        <NavLink to="/live" className="btn" aria-label="Record" title="Record"><Mic size={17} aria-hidden="true" /></NavLink>
      </div>

      {progress !== null && (
        <NavLink to="/upload" className="side-job" {...tip(`Analysing, ${Math.round(progress * 100)}%`)}>
          <span className="ring" style={{ "--p": progress } as React.CSSProperties} />
          <span><b>{job!.file.name}</b><small>{job!.windows ? `${clock(job!.until)} of ${clock(job!.draft.duration)}` : "Getting ready"}</small></span>
        </NavLink>
      )}

      <nav className="side-nav" aria-label="Main">
        <button type="button" onClick={onSearch} {...tip("Search")}><Search size={17} aria-hidden="true" /> <span>Search</span> <kbd>{/Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K"}</kbd></button>
        <NavLink to="/" end {...tip("Home")}><House size={17} aria-hidden="true" /> <span>Home</span> {left > 0 && <em>{left}</em>}</NavLink>
        <NavLink to="/find" {...tip("Find")}><TextSearch size={17} aria-hidden="true" /> <span>Find</span></NavLink>
        <NavLink to="/analytics" {...tip("Patterns")}><ChartNoAxesColumn size={17} aria-hidden="true" /> <span>Patterns</span></NavLink>
        <NavLink to="/reports" {...tip("Reports")}><FileText size={17} aria-hidden="true" /> <span>Reports</span></NavLink>
      </nav>

      {!collapsed && sessions.length > 0 && (
        <div className="side-recent">
          <h2>Recent</h2>
          <ul>{sessions.slice(0, RECENT).map((s) => <Recent key={s.id} session={s} on={pathname === `/r/${s.id}`} />)}</ul>
          {sessions.length > RECENT && <NavLink to="/reports" className="quiet">All {sessions.length} recordings</NavLink>}
        </div>
      )}

      <Account named={!collapsed} inSidebar />
    </aside>
  );
}

function Recent({ session, on }: { session: Session; on: boolean }) {
  const moments = useMemo(() => findMoments(session), [session]);
  return (
    <li>
      <NavLink to={`/r/${session.id}`} className={on ? "active" : undefined}>
        <span>{nameOf(session)}</span>
        {/* Where its moments fall, as a tiny map of the recording. */}
        <i className="map" aria-hidden="true">
          {moments.map((m) => <i key={m.id} style={{ left: `${(m.start / Math.max(1, session.duration)) * 100}%`, background: `var(--${m.emotion})` }} />)}
        </i>
      </NavLink>
    </li>
  );
}
