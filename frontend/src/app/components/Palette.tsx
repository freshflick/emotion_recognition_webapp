import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Command } from "cmdk";
import { useTheme } from "next-themes";
import { glide } from "../lib/motion";
import { AudioLines, ChartNoAxesColumn, CornerDownLeft, FileText, House, Mic, Moon, Search, Sun, Upload } from "lucide-react";
import { clock, day, nameOf } from "../lib/format";
import { allLines, search } from "../lib/terms";
import { useSessionStore } from "../utils/emotionEngine";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

const PLACES = [
  { to: "/", label: "Home", icon: House },
  { to: "/upload", label: "Add a file", icon: Upload },
  { to: "/live", label: "Record", icon: Mic },
  { to: "/find", label: "Find", icon: Search },
  { to: "/analytics", label: "Patterns", icon: ChartNoAxesColumn },
  { to: "/reports", label: "Reports", icon: FileText },
];

/** Any recording, any line that was said, any page, from the keyboard. */
export function Palette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const sessions = useSessionStore();
  const { resolvedTheme, setTheme } = useTheme();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, onOpenChange]);
  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const lines = useMemo(() => (open && q.length > 1 ? search(allLines(sessions), q).slice(0, 7) : []), [open, q, sessions]);
  const recordings = sessions.filter((s) => !q || nameOf(s).toLowerCase().includes(q)).slice(0, q ? 6 : 5);
  const places = PLACES.filter((p) => !q || p.label.toLowerCase().includes(q));
  const go = (to: string) => {
    onOpenChange(false);
    navigate(to, { viewTransition: true });
  };
  const dark = resolvedTheme === "dark";
  const themeLabel = dark ? "Switch to chart paper" : "Switch to smoked paper";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="palette">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">Find a recording, something that was said, or a page.</DialogDescription>
        <Command shouldFilter={false} loop>
          <div className="palette-top">
            <Search size={18} aria-hidden="true" />
            <Command.Input value={query} onValueChange={setQuery} placeholder="A recording, or something that was said" />
          </div>
          <Command.List>
            <Command.Empty>Nothing matches “{query.trim()}”.</Command.Empty>
            {recordings.length > 0 && (
              <Command.Group heading="Recordings">
                {recordings.map((s) => (
                  <Command.Item key={s.id} value={`r-${s.id}`} onSelect={() => go(`/r/${s.id}`)}>
                    <AudioLines size={16} aria-hidden="true" /><span>{nameOf(s)}</span><small>{day(s.timestamp)}</small>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
            {lines.length > 0 && (
              <Command.Group heading="Said in a recording">
                {lines.map(({ session, line, emotion }) => (
                  <Command.Item key={`${session.id}-${line.timestamp}`} value={`l-${session.id}-${line.timestamp}`} onSelect={() => go(`/r/${session.id}?t=${line.timestamp}`)}>
                    <i className="dot" style={{ background: `var(--${emotion})` }} /><span>{line.transcript}</span><small>{clock(line.timestamp)}</small>
                  </Command.Item>
                ))}
                <Command.Item value="compare" onSelect={() => go(`/find?q=${encodeURIComponent(query.trim())}`)}>
                  <CornerDownLeft size={16} aria-hidden="true" /><span>See how people sound when they say “{query.trim()}”</span>
                </Command.Item>
              </Command.Group>
            )}
            {(places.length > 0 || themeLabel.toLowerCase().includes(q)) && (
              <Command.Group heading="Go to">
                {places.map(({ to, label, icon: Icon }) => (
                  <Command.Item key={to} value={`p-${to}`} onSelect={() => go(to)}><Icon size={16} aria-hidden="true" /><span>{label}</span></Command.Item>
                ))}
                {themeLabel.toLowerCase().includes(q) && (
                  <Command.Item value="theme" onSelect={() => { onOpenChange(false); glide(() => setTheme(dark ? "light" : "dark")); }}>
                    {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}<span>{themeLabel}</span>
                  </Command.Item>
                )}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
