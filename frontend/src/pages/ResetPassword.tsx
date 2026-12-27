import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, errorMessage, fieldErrors } from "../api/client";
import Alert from "../components/Alert";
import FormField from "../components/FormField";

export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token");
  const [form, setForm] = useState({ password: "", confirm: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [e.target.name]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (form.password !== form.confirm) {
      setErrors({ confirm: "Passwords do not match." });
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await api.post("/auth/reset-password", { token, newPassword: form.password });
      navigate("/login", { replace: true, state: { notice: "Password reset. Sign in with your new password." } });
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors({ password: fields.newPassword ?? "" });
      setError(fields.token ?? (fields.newPassword ? "" : errorMessage(err)));
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <div className="auth-wrap">
        <div className="card auth-card">
          <h1>Invalid reset link</h1>
          <p className="muted">This link is incomplete. Please request a new one.</p>
          <Link to="/forgot-password">Request a new link</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-wrap">
      <form className="card auth-card" onSubmit={submit}>
        <h1>Set a new password</h1>
        <Alert>{error}</Alert>
        <FormField label="New password" name="password" type="password" autoComplete="new-password" required value={form.password} onChange={set} error={errors.password} />
        <FormField label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required value={form.confirm} onChange={set} error={errors.confirm} />
        <button type="submit" disabled={busy}>{busy ? "Saving..." : "Reset password"}</button>
        <div className="links"><Link to="/login">Back to sign in</Link></div>
      </form>
    </div>
  );
}
