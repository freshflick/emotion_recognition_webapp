import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ChevronLeft, Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../contexts/AuthContext";
import { findMoments } from "../lib/moments";
import { SAMPLE } from "../lib/sample";
import { buildTrace } from "../lib/trace";
import { supabase } from "../lib/supabase";
import { Drum } from "./Drum";

export function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const { signIn, signUp, isDevMode, mfaRequired, verifyMfa } = useAuth();
  const [mfaCode, setMfaCode] = useState("");
  const [isVerifyingMfa, setIsVerifyingMfa] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const isPending = isLoading || isVerifyingMfa || isSendingReset;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    if (!email || !password) {
      toast.error("Please fill in all fields");
      return;
    }
    if (mode === "signup" && password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }

    setIsLoading(true);
    try {
      if (mode === "signup") {
        const { needsConfirmation } = await signUp(email, password);
        if (needsConfirmation) {
          toast.success("Account created. Check your email to confirm it.");
          setMode("signin");
          return;
        }
      } else {
        await signIn(email, password);
      }
      toast.success(mode === "signup" ? "Account created!" : "Welcome back!");
      // No navigate() needed on success — routes.tsx redirects away from
      // /login as soon as the auth state flips.
      navigate("/", { viewTransition: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (isPending) return;
    if (isDevMode) {
      toast.info("Password reset needs Supabase configured (see the README)");
      return;
    }
    if (!email) {
      toast.error("Enter your email address first");
      return;
    }
    setIsSendingReset(true);
    try {
      const { error } = await supabase!.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) toast.error(error.message);
      else toast.success("Password reset link sent. Check your email.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send password reset link");
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    if (mfaCode.length !== 6) {
      toast.error("Enter the 6-digit code");
      return;
    }
    setIsVerifyingMfa(true);
    try {
      await verifyMfa(mfaCode);
      toast.success("Welcome back!");
      navigate("/", { viewTransition: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setIsVerifyingMfa(false);
    }
  };

  const signup = mode === "signup";

  return (
    <main className="door">
      <div className="door-form">
        <Link viewTransition className="back" to="/"><ChevronLeft size={16} aria-hidden="true" /> Emphona</Link>
        {mfaRequired ? (
          <form onSubmit={handleVerifyMfa}>
            <h1>Enter your code</h1>
            <p className="mute">Six digits from your authenticator app.</p>
            <label className="field">
              <span>Code</span>
              <input className="code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={mfaCode} disabled={isPending} onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ""))} autoFocus />
            </label>
            <button type="submit" className="btn btn-ink btn-big" disabled={isPending}>{isVerifyingMfa ? "Checking" : "Continue"}</button>
          </form>
        ) : (
          <form onSubmit={handleSubmit}>
            <h1>{signup ? "Create an account" : "Sign in"}</h1>
            <p className="mute">
              {signup ? "Already have one? " : "New here? "}
              <button type="button" className="ln" disabled={isPending} onClick={() => setMode(signup ? "signin" : "signup")}>{signup ? "Sign in" : "Create an account"}</button>
            </p>
            <label className="field"><span>Email</span><input type="email" value={email} disabled={isPending} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
            <div className="field">
              <span><label htmlFor="password">Password</label></span>
              <div className="reveal">
                <input id="password" type={showPassword ? "text" : "password"} value={password} disabled={isPending} onChange={(e) => setPassword(e.target.value)} autoComplete={signup ? "new-password" : "current-password"} />
                <button type="button" className="icon-btn" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"}>
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {signup && <small>At least 6 characters.</small>}
            </div>
            <button type="submit" className="btn btn-ink btn-big" disabled={isPending}>
              {isLoading ? (signup ? "Creating your account" : "Signing in") : signup ? "Create account" : "Sign in"}
            </button>
            {!signup && <button type="button" className="quiet" onClick={() => void handleForgotPassword()} disabled={isPending}>{isSendingReset ? "Sending the link" : "Forgot your password?"}</button>}
            {isDevMode && <p className="notice">Local development: any email and password will do, and nothing is saved between reloads. Add Supabase keys to .env for real accounts.</p>}
          </form>
        )}
      </div>
      <SideDrum />
    </main>
  );
}

function SideDrum() {
  const timeRef = useRef(80);
  const moments = useMemo(() => findMoments(SAMPLE), []);
  const trace = useMemo(() => buildTrace(SAMPLE), []);
  return <div className="door-drum lit-room" aria-hidden="true"><Drum trace={trace} moments={moments} timeRef={timeRef} idle /></div>;
}
