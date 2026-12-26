import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useTheme } from "next-themes";
import { glide } from "../lib/motion";
import { ChartNoAxesColumn, FileText, Info, LogOut, Moon, Settings, Sun, User, Volume2, VolumeX } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useUser } from "../contexts/UserContext";
import { setSound, soundOn, tick } from "../lib/sound";

/** Your picture, and the few things that hang off it. */
export function Account({ inBar = false }: { inBar?: boolean }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user } = useUser();
  const { signOut } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [sound, setSoundState] = useState(soundOn);
  const root = useRef<HTMLDivElement>(null);
  const dark = resolvedTheme === "dark";

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="account" ref={root}>
      <button type="button" className="account-btn" aria-label="Your account" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="avatar">{user.avatar ? <img src={user.avatar} alt="" /> : (user.name.charAt(0) || "U").toUpperCase()}</span>
      </button>
      {open && (
        <div className="menu">
          {/* The bottom bar has no room for these two. */}
          {!inBar && (
            <>
              <Link viewTransition to="/analytics"><ChartNoAxesColumn size={16} aria-hidden="true" /> Patterns</Link>
              <Link viewTransition to="/reports"><FileText size={16} aria-hidden="true" /> Reports</Link>
            </>
          )}
          <Link viewTransition to="/profile"><User size={16} aria-hidden="true" /> Profile</Link>
          <Link viewTransition to="/settings"><Settings size={16} aria-hidden="true" /> Settings</Link>
          <button type="button" onClick={() => glide(() => setTheme(dark ? "light" : "dark"))}>
            {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />} {dark ? "Chart paper" : "Smoked paper"}
          </button>
          <button type="button" aria-pressed={sound} onClick={() => { setSound(!sound); setSoundState(!sound); tick(); }}>
            {sound ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />} {sound ? "Sounds on" : "Sounds off"}
          </button>
          <Link viewTransition to="/welcome"><Info size={16} aria-hidden="true" /> About Emphona</Link>
          <button type="button" onClick={async () => { await signOut(); navigate("/", { viewTransition: true }); }}><LogOut size={16} aria-hidden="true" /> Sign out</button>
        </div>
      )}
    </div>
  );
}
