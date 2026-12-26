import { RouterProvider } from "react-router";
import { ThemeProvider } from "next-themes";
import { Toaster } from "./components/ui/sonner";
import { UserProvider } from "./contexts/UserContext";
import { AccentProvider } from "./contexts/AccentContext";
import { AuthProvider } from "./contexts/AuthContext";
import { SessionsProvider } from "./contexts/SessionsContext";
import { AnalysisProvider } from "./contexts/AnalysisContext";
import { router } from "./routes";

export default function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
      <AccentProvider>
        <AuthProvider>
          {/* Inside AuthProvider: it loads saved reports once signed in. */}
          <SessionsProvider>
            <AnalysisProvider>
              <UserProvider>
                <RouterProvider router={router} />
                <Toaster position="top-center" />
              </UserProvider>
            </AnalysisProvider>
          </SessionsProvider>
        </AuthProvider>
      </AccentProvider>
    </ThemeProvider>
  );
}
