import { learningOn, setLearning } from "../utils/emotionEngine";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useTheme } from "next-themes";
import { glide, motionChoice, setMotion } from "../lib/motion";
import { toast } from "sonner";
import { useAccent, type AccentColor } from "../contexts/AccentContext";
import { useAuth } from "../contexts/AuthContext";
import { useUser } from "../contexts/UserContext";
import { fieldOn, setField } from "../lib/field";
import { setSound, soundOn, tick } from "../lib/sound";
import { supabase } from "../lib/supabase";
import { LoadingPanel } from "./LoadingPanel";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Scribe } from "./Scribe";

const PAPERS = [
  { value: "dark", label: "Smoked paper", note: "Dark" },
  { value: "light", label: "Chart paper", note: "Light" },
  { value: "system", label: "Same as my device", note: "Automatic" },
];
/** Saved names predate the current colours, so they stay as they are. */
const PENS: { id: AccentColor; label: string }[] = [
  { id: "green", label: "Green" },
  { id: "blue", label: "Teal" },
  { id: "violet", label: "Violet" },
  { id: "red", label: "Pink" },
  { id: "orange", label: "Rust" },
  { id: "amber", label: "Lime" },
];

export function Settings() {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const { user } = useUser();
  const { theme, setTheme } = useTheme();
  const { accent, setAccent } = useAccent();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [twoFAEnabled, setTwoFAEnabled] = useState(false);
  const [showQRDialog, setShowQRDialog] = useState(false);
  const [verifyCode, setVerifyCode] = useState("");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrCodeSvg, setQrCodeSvg] = useState<string>("");
  const [manualSecret, setManualSecret] = useState<string>("");
  const [isLoadingFactors, setIsLoadingFactors] = useState(true);
  const [factorsError, setFactorsError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadFactors = async () => {
      try {
        if (!supabase) throw new Error("Supabase client not initialized");
        const { data, error } = await supabase.auth.mfa.listFactors();
        if (error) throw error;
        if (active) setTwoFAEnabled(data.totp.some((factor) => factor.status === "verified"));
      } catch (error) {
        if (active) setFactorsError(error instanceof Error ? error.message : "Could not load two-factor authentication status");
      } finally {
        if (active) setIsLoadingFactors(false);
      }
    };
    void loadFactors();
    return () => { active = false; };
  }, []);

  const handleChangePassword = async () => {
    if (pendingAction) return;
    if (!supabase) {
      toast.error("Supabase client not initialized");
      return;
    }

    if (!currentPassword || !newPassword || !confirmPassword) {
      toast.error("Please fill in all password fields");
      return;
    }

    if (newPassword !== confirmPassword) {
      toast.error("New passwords do not match");
      return;
    }

    if (newPassword.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }

    setPendingAction("Updating password");
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
        current_password: currentPassword,
      });

      if (error) {
        toast.error(error.message);
      } else {
        toast.success("Password changed successfully");
        await signOut();
        navigate("/login", { replace: true, viewTransition: true });
      }
    } catch (error) {
      toast.error("An unexpected error occurred");
      console.error(error);
    } finally {
      setPendingAction(null);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    }

  };

  const handleCloseQRDialog = async () => {
    if (pendingAction) return;
    if (!supabase) {
      setShowQRDialog(false);
      return;
    }

    setPendingAction("Cancelling two-factor setup");
    try {
      // If enrollment was started but not verified, remove the pending factor.
      if (factorId && !twoFAEnabled) {
        const { error } = await supabase.auth.mfa.unenroll({ factorId });
        if (error) throw error;
      }
    } catch (error) {
      console.error("Failed to cancel 2FA enrollment:", error);
      toast.error("Could not cancel two-factor enrollment");
    } finally {
      setFactorId(null);
      setQrCodeSvg("");
      setManualSecret("");
      setVerifyCode("");
      setShowQRDialog(false);
      setPendingAction(null);
    }
  };

  const handleStartEnrollment = async () => {
    if (!supabase || pendingAction || isLoadingFactors || factorsError) return;
    setPendingAction("Setting up two-factor authentication");
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Authenticator App",
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      setFactorId(data.id);
      setQrCodeSvg(data.totp.qr_code);
      setManualSecret(data.totp.secret);
      setVerifyCode("");
      setShowQRDialog(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start two-factor enrollment");
    } finally {
      setPendingAction(null);
    }
  };

  const handleVerifyEnrollment = async () => {
    if (!supabase || !factorId || pendingAction) return;
    setPendingAction("Verifying two-factor authentication");
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId,
      });
      if (challengeError) {
        toast.error(challengeError.message);
        return;
      }

      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code: verifyCode,
      });
      if (verifyError) {
        toast.error("That code didn’t work. Try again.");
        return;
      }

      setTwoFAEnabled(true);
      setShowQRDialog(false);
      toast.success("Two-factor authentication enabled");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not verify two-factor enrollment");
    } finally {
      setPendingAction(null);
    }
  };

  const handleDisable2FA = async () => {
    if (!supabase || pendingAction || isLoadingFactors || factorsError) return;
    setPendingAction("Disabling two-factor authentication");
    try {
      const { data, error: factorsFetchError } = await supabase.auth.mfa.listFactors();
      if (factorsFetchError) throw factorsFetchError;
      const factor = data?.totp?.[0];
      if (!factor) return;

      const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
      if (error) {
        toast.error(error.message);
        return;
      }
      setTwoFAEnabled(false);
      toast.success("Two-factor authentication disabled");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not disable two-factor authentication");
    } finally {
      setPendingAction(null);
    }
  };

  const [sound, setSoundState] = useState(soundOn);
  const [moving, setMoving] = useState(fieldOn);
  const [learning, setLearningState] = useState(learningOn);

  return (
    <>
      <header className="head-block"><h1><Scribe>Settings</Scribe></h1></header>
      {pendingAction && !showQRDialog && <LoadingPanel title={pendingAction} />}

      <section className="setting">
        <div><h2>Appearance</h2><p className="mute">The two papers seismographs have used.</p></div>
        <div className="setting-body">
          <div className="papers" role="radiogroup" aria-label="Paper">
            {PAPERS.map(({ value, label, note }) => (
              <button key={value} type="button" role="radio" aria-checked={theme === value} className={`paper paper-${value}`} onClick={() => glide(() => setTheme(value))}>
                <svg viewBox="0 0 120 44" aria-hidden="true"><path d="M0 22h20l4-8 5 17 6-23 6 28 5-19 5 11 4-6h16l4-5 5 11 4-7h36" /></svg>
                <b>{label}</b><small>{note}</small>
              </button>
            ))}
          </div>
          <fieldset className="ask">
            <legend>Pen</legend>
            {PENS.map(({ id, label }) => (
              <button key={id} type="button" className="chip" aria-pressed={accent === id} onClick={() => setAccent(id)}>
                <i className="dot" data-accent={id} style={{ background: "var(--pen)" }} /> {label}
              </button>
            ))}
          </fieldset>
          <fieldset className="ask">
            <legend>Motion</legend>
            {([["device", "Same as my device"], ["full", "On"], ["less", "Off"]] as const).map(([value, label]) => (
              <button key={value} type="button" className="chip" aria-pressed={motionChoice() === value} onClick={() => setMotion(value)}>{label}</button>
            ))}
          </fieldset>
          <label className="switch">
            <input type="checkbox" role="switch" checked={sound} onChange={(e) => { setSound(e.target.checked); setSoundState(e.target.checked); tick(); }} />
            <span><b>Sounds</b><small>A quiet tick when the pen passes a moment.</small></span>
          </label>
          <label className="switch">
            <input type="checkbox" role="switch" checked={moving} onChange={(e) => { setField(e.target.checked); setMoving(e.target.checked); }} />
            <span><b>Moving background</b><small>Characters that ripple with whatever is playing.</small></span>
          </label>
          <label className="switch">
            <input type="checkbox" role="switch" checked={learning} onChange={(e) => { setLearning(e.target.checked); setLearningState(e.target.checked); }} />
            <span><b>Learn from my answers</b><small>Adjusts readings to what you hear, once that’s shown to help.</small></span>
          </label>
        </div>
      </section>

      <section className="setting">
        <div><h2>Password</h2><p className="mute">Changing it signs you out.</p></div>
        <form className="setting-body form" onSubmit={(e) => { e.preventDefault(); void handleChangePassword(); }}>
          <label className="field"><span>Current password</span><input type="password" autoComplete="current-password" value={currentPassword} disabled={!!pendingAction} onChange={(e) => setCurrentPassword(e.target.value)} /></label>
          <label className="field"><span>New password</span><input type="password" autoComplete="new-password" value={newPassword} disabled={!!pendingAction} onChange={(e) => setNewPassword(e.target.value)} /><small>At least 8 characters.</small></label>
          <label className="field"><span>New password again</span><input type="password" autoComplete="new-password" value={confirmPassword} disabled={!!pendingAction} onChange={(e) => setConfirmPassword(e.target.value)} /></label>
          <button type="submit" className="btn" disabled={!!pendingAction}>Change password</button>
        </form>
      </section>

      <section className="setting">
        <div><h2>Two-step sign-in</h2><p className="mute">Asks for a code from your phone as well as your password.</p></div>
        <div className="setting-body">
          {isLoadingFactors ? <LoadingPanel title="Checking" /> : factorsError ? (
            <p role="alert" className="error">This couldn’t be checked: {factorsError}. Reload the page to try again.</p>
          ) : twoFAEnabled ? (
            <>
              <p>On. Your account needs a code from your authenticator app.</p>
              <button type="button" className="btn" disabled={!!pendingAction} onClick={() => void handleDisable2FA()}>Turn off</button>
            </>
          ) : (
            <>
              <p>Off. Works with Google Authenticator, Authy, 1Password and similar apps.</p>
              <button type="button" className="btn" disabled={!!pendingAction} onClick={() => void handleStartEnrollment()}>Set up</button>
            </>
          )}
        </div>
      </section>

      <section className="setting">
        <div><h2>Account</h2></div>
        <dl className="setting-body plain-list">
          <div><dt>Email</dt><dd>{user.email}</dd></div>
          <div><dt>Created</dt><dd>{new Date(user.createdAt).toLocaleDateString()}</dd></div>
          <div><dt>Account ID</dt><dd className="id">{user.id}</dd></div>
        </dl>
      </section>

      <Dialog open={showQRDialog} onOpenChange={(open) => { if (open) setShowQRDialog(true); else void handleCloseQRDialog(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Set up two-step sign-in</DialogTitle>
            <DialogDescription>Scan this with your authenticator app, then type the six digits it shows.</DialogDescription>
          </DialogHeader>
          <div className="qr">
            <img src={qrCodeSvg} alt="QR code for your authenticator app" width="180" height="180" />
            <form onSubmit={(e) => { e.preventDefault(); void handleVerifyEnrollment(); }}>
              <label className="field"><span>Code</span><input className="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={verifyCode} disabled={!!pendingAction} onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ""))} /></label>
              <button type="submit" className="btn btn-ink" disabled={!!pendingAction || verifyCode.length !== 6}>{pendingAction ? "Checking" : "Turn on"}</button>
            </form>
          </div>
          <p className="mute small">Can’t scan it? Type this key instead: <code>{manualSecret}</code></p>
        </DialogContent>
      </Dialog>
    </>
  );
}
