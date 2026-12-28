import { useState, type ChangeEvent, type FormEvent } from "react";
import { api, errorMessage, fieldErrors } from "../api/client";
import type { Session } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import Alert from "../components/Alert";
import FormField from "../components/FormField";
import { formatDate } from "../utils/format";

function ProfileForm() {
  const { user, refreshUser } = useAuth();
  const [form, setForm] = useState({ firstName: user!.firstName, lastName: user!.lastName, phone: user!.phone });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [e.target.name]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(""); setError(""); setErrors({}); setBusy(true);
    try {
      await api.patch("/users/me", form);
      await refreshUser();
      setMessage("Profile updated.");
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      if (!Object.keys(fields).length) setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2 style={{ marginTop: 0 }}>Profile</h2>
      <Alert kind="success">{message}</Alert>
      <Alert>{error}</Alert>
      <div className="grid2">
        <FormField label="Email" name="email" value={user!.email} readOnly hint="Your email is your login and cannot be changed here." />
        <FormField label="Role" name="role" value={user!.role} readOnly hint="Roles are assigned by an administrator." />
        <FormField label="First name" name="firstName" required value={form.firstName} onChange={set} error={errors.firstName} />
        <FormField label="Last name" name="lastName" value={form.lastName} onChange={set} error={errors.lastName} />
        <FormField label="Phone" name="phone" value={form.phone} onChange={set} error={errors.phone} />
        <FormField label="Member since" name="since" value={formatDate(user!.createdAt)} readOnly />
      </div>
      <button type="submit" disabled={busy}>{busy ? "Saving..." : "Save profile"}</button>
    </form>
  );
}

function ChangePasswordForm() {
  const { adoptSession } = useAuth();
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [e.target.name]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(""); setError("");
    if (form.newPassword !== form.confirm) {
      setErrors({ confirm: "Passwords do not match." });
      return;
    }
    setErrors({}); setBusy(true);
    try {
      // The server ends my other sessions and returns a fresh session, so this device stays signed in.
      const { data } = await api.post<Session>("/auth/change-password", { currentPassword: form.currentPassword, newPassword: form.newPassword });
      adoptSession(data);
      setForm({ currentPassword: "", newPassword: "", confirm: "" });
      setMessage("Password changed. Your other devices were signed out.");
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      if (!Object.keys(fields).length) setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2 style={{ marginTop: 0 }}>Change password</h2>
      <Alert kind="success">{message}</Alert>
      <Alert>{error}</Alert>
      <FormField label="Current password" name="currentPassword" type="password" autoComplete="current-password" required value={form.currentPassword} onChange={set} error={errors.currentPassword} />
      <FormField label="New password" name="newPassword" type="password" autoComplete="new-password" required value={form.newPassword} onChange={set} error={errors.newPassword} />
      <FormField label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required value={form.confirm} onChange={set} error={errors.confirm} />
      <button type="submit" disabled={busy}>{busy ? "Changing..." : "Change password"}</button>
    </form>
  );
}

export default function Profile() {
  return (
    <div style={{ maxWidth: 760 }}>
      <h1>My profile</h1>
      <ProfileForm />
      <ChangePasswordForm />
    </div>
  );
}
