import { useEffect } from "react";
import { RouterProvider } from "react-router";
import { toast } from "sonner";
import { deviceWantsLess, motionChoice, setMotion, useMotion } from "./lib/motion";
import { ThemeProvider } from "next-themes";
import { Toaster } from "./components/ui/sonner";
import { UserProvider } from "./contexts/UserContext";
import { AccentProvider } from "./contexts/AccentContext";
import { AuthProvider } from "./contexts/AuthContext";
import { SessionsProvider } from "./contexts/SessionsContext";
import { AnalysisProvider } from "./contexts/AnalysisContext";
import { SoundField } from "./components/SoundField";
import { router } from "./routes";

/** Say why the app is holding still, once, and offer the choice. */
function useMotionOffer() {
  useEffect(() => {
    if (!deviceWantsLess() || motionChoice() !== "device") return;
    const id = setTimeout(() => {
      toast("Motion is off", {
        description: "Your device asks for less of it, so Emphona is holding still.",
        position: "bottom-center",
        duration: Infinity,
        action: { label: "Turn it on", onClick: () => setMotion("full") },
        cancel: { label: "Keep it off", onClick: () => setMotion("less") },
      });
    }, 1200);
    return () => clearTimeout(id);
  }, []);
}

export default function App() {
  const motion = useMotion();
  useMotionOffer();
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
      <AccentProvider>
        <AuthProvider>
          {/* Inside AuthProvider: it loads saved reports once signed in. */}
          <SessionsProvider>
            <AnalysisProvider>
              <UserProvider>
                <SoundField key={motion} />
                {/* Starts again when motion is switched, so every page picks it up. */}
                <RouterProvider key={motion} router={router} />
                <Toaster position="top-center" />
              </UserProvider>
            </AnalysisProvider>
          </SessionsProvider>
        </AuthProvider>
      </AccentProvider>
    </ThemeProvider>
  );
}
