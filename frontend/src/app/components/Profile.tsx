import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useUser } from "../contexts/UserContext";
import { plural, spoken } from "../lib/format";
import { agreement } from "../lib/patterns";
import { supabase } from "../lib/supabase";
import { useSessionStore } from "../utils/emotionEngine";
import { LoadingPanel } from "./LoadingPanel";

export function Profile() {
  const { user, pendingEmail, updateUserProfile } = useUser();
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState({
    name: user.name,
    email: user.email,
    bio: user.bio || "",
    avatar: user.avatar || "",
  });

  useEffect(() => {
    if (!isEditing) {
      setFormData({ name: user.name, email: user.email, bio: user.bio || "", avatar: user.avatar || "" });
    }
  }, [user, isEditing]);

  const sessions = useSessionStore();
  const totalSessions = sessions.length;
  const totalDuration = sessions.reduce((sum, s) => sum + s.duration, 0);
  const memberSince = new Date(user.createdAt).toLocaleDateString();
  const checked = agreement(sessions);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !supabase) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be under 5MB");
      return;
    }

    setIsUploadingAvatar(true);
    try {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser) throw new Error("Not signed in");

      const ext = file.name.split(".").pop();
      const path = `${authUser.id}/avatar.${ext}`;

      const { error: uploadError } = await supabase.storage
          .from("avatars")
          .upload(path, file, { upsert: true }); // upsert so re-uploading replaces the old one
      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage.from("avatars").getPublicUrl(path);

      const bustedUrl = `${publicUrl}?t=${Date.now()}`;

      // Persist through updateUserProfile (which now writes to Supabase Auth
      // metadata too) rather than setting local state directly — otherwise
      // this avatar would get wiped on the next token refresh, same as the
      // name/bio bug this file used to have.
      await updateUserProfile({avatar: bustedUrl});
      setFormData((prev) => ({ ...prev, avatar: bustedUrl }));
      toast.success("Profile picture updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleSave = async () => {
    if (!formData.name.trim()) {
      toast.error("Name cannot be empty");
      return;
    }
    if (!formData.email.trim()) {
      toast.error("Email cannot be empty");
      return;
    }

    const emailChanged = formData.email.trim() !== user.email;

    setIsSaving(true);
    try {
      await updateUserProfile({
        name: formData.name,
        email: formData.email.trim(),
        bio: formData.bio,
        avatar: formData.avatar,
      });

      setIsEditing(false);
      toast.success(
          emailChanged
              ? "Email change requested. Check both your current and new inboxes for confirmation links."
              : "Profile updated successfully",
      );
    } catch (err) {
      // Previously this always showed a success toast even when the write
      // failed, because updateUserProfile only touched local state and
      // couldn't fail. Now it can (e.g. Supabase rejects the email change),
      // so surface that instead of pretending it worked.
      toast.error(err instanceof Error ? err.message : "Could not save profile");
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setFormData({
      name: user.name,
      email: user.email,
      bio: user.bio || "",
      avatar: user.avatar || "",
    });
    setIsEditing(false);
  };

  const initial = (formData.name.charAt(0) || "U").toUpperCase();
  return (
    <>
      <header className="who">
        <div className="who-photo">{formData.avatar ? <img src={formData.avatar} alt="" /> : initial}</div>
        <div>
          <h1>{user.name}</h1>
          <p className="mute">{user.email}</p>
        </div>
        {!isEditing && <button type="button" className="btn" onClick={() => setIsEditing(true)}>Edit profile</button>}
      </header>

      {(isSaving || isUploadingAvatar) && <LoadingPanel title={isUploadingAvatar ? "Uploading your photo" : "Saving your profile"} />}
      {pendingEmail && pendingEmail !== user.email && (
        <p role="status" className="notice">Your change to {pendingEmail} is waiting to be confirmed. Check both inboxes, and keep signing in with {user.email} until then.</p>
      )}

      {isEditing ? (
        <form className="form" onSubmit={(e) => { e.preventDefault(); void handleSave(); }}>
          <div>
            <input ref={fileInputRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Profile photo" onChange={(e) => void handleAvatarUpload(e)} />
            <button type="button" className="btn" disabled={isUploadingAvatar} onClick={() => fileInputRef.current?.click()}>Choose a photo</button>
          </div>
          <label className="field"><span>Name</span><input value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} /></label>
          <label className="field">
            <span>Email</span>
            <input type="email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
            {formData.email !== user.email && <small>This changes once you confirm it from your inbox.</small>}
          </label>
          <label className="field"><span>About you</span><textarea rows={4} value={formData.bio} onChange={(e) => setFormData({ ...formData, bio: e.target.value })} /></label>
          <div className="actions">
            <button type="submit" className="btn btn-ink" disabled={isSaving}>{isSaving ? "Saving" : "Save"}</button>
            <button type="button" className="btn" onClick={handleCancel} disabled={isSaving}>Cancel</button>
          </div>
        </form>
      ) : (
        <>
          {user.bio && <p className="lead">{user.bio}</p>}
          <dl className="stats">
            <div><dt>Recordings</dt><dd>{totalSessions}</dd></div>
            <div><dt>Listened to</dt><dd>{spoken(totalDuration)}</dd></div>
            <div><dt>Labels you agreed with</dt><dd>{checked.total ? `${Math.round((checked.agreed / checked.total) * 100)}%` : "None checked"}</dd>{checked.total > 0 && <small>{checked.agreed} of {plural(checked.total, "line")}</small>}</div>
            <div><dt>Member since</dt><dd>{memberSince}</dd></div>
          </dl>
        </>
      )}
    </>
  );
}
