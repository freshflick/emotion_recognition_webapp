import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../lib/supabase";

export function ResetPassword() {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    if (!supabase) {
      toast.error("Password reset is not configured");
      return;
    }
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    if (password !== confirmation) {
      toast.error("Passwords do not match");
      return;
    }

    setIsSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw new Error(error.message);
      toast.success("Password updated. Sign in with your new password.");
      await signOut();
      navigate("/login", { replace: true, viewTransition: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update password");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className="door is-single">
      <div className="door-form">
        <form onSubmit={handleSubmit}>
          <h1>Set a new password</h1>
          <p className="mute">You’ll sign in with it straight after.</p>
          <label className="field"><span>New password</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /><small>At least 8 characters.</small></label>
          <label className="field"><span>Same password again</span><input type="password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} autoComplete="new-password" /></label>
          <button type="submit" className="btn btn-ink btn-big" disabled={isSaving}>{isSaving ? "Saving" : "Save password"}</button>
        </form>
      </div>
    </main>
  );
}
