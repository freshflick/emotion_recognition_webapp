import { useEffect, useRef, useState } from "react";
import { Outlet, ScrollRestoration, useNavigate } from "react-router";
import { useMedia } from "../lib/useMedia";
import { toast } from "sonner";
import { useAnalysis, problemWith } from "../contexts/AnalysisContext";
import { useSessions } from "../contexts/SessionsContext";
import { Bar } from "./Bar";
import { Dock } from "./Dock";
import { Palette } from "./Palette";

/** Drop a recording on any page to start analysing it. */
function DropAnywhere() {
  const navigate = useNavigate();
  const { start } = useAnalysis();
  const [over, setOver] = useState(false);
  const depth = useRef(0);

  useEffect(() => {
    const hasFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFile(e)) return;
      depth.current++;
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFile(e)) return;
      if (--depth.current <= 0) setOver(false);
    };
    const move = (e: DragEvent) => hasFile(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      const problem = problemWith(file);
      if (problem) return void toast.error(problem);
      start(file);
      navigate("/upload", { viewTransition: true });
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", move);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", move);
      window.removeEventListener("drop", drop);
    };
  }, [navigate, start]);

  return over ? <div className="drop-over"><p>Drop it here to analyse it</p></div> : null;
}

export function Root() {
  const { isMock } = useSessions();
  const wide = useMedia("(min-width: 961px)");
  const [searching, setSearching] = useState(false);
  const search = () => setSearching(true);
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      {wide && <Bar onSearch={search} />}
      <main id="main" className="page">
        {/* Results are only as real as the backend serving them. */}
        {isMock && <p className="notice">Test mode: transcripts and emotions are random placeholders, because the trained model isn’t loaded.</p>}
        <Outlet />
      </main>
      {!wide && <Dock onSearch={search} />}
      <Palette open={searching} onOpenChange={setSearching} />
      <DropAnywhere />
      <ScrollRestoration />
    </div>
  );
}
