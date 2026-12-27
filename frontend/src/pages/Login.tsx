import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { errorMessage } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import Alert from "../components/Alert";
import FormField from "../components/FormField";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as { notice?: string; from?: { pathname: string } } | null;
  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [e.target.name]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await login(form.email.trim(), form.password);
      navigate(state?.from?.pathname || "/", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <form className="card auth-card" onSubmit={submit}>
        <h1>Sign in to FixTrack</h1>
        <Alert kind="success">{state?.notice}</Alert>
        <Alert>{error}</Alert>
        <FormField label="Email" name="email" type="email" autoComplete="username" required value={form.email} onChange={set} />
        <FormField label="Password" name="password" type="password" autoComplete="current-password" required value={form.password} onChange={set} />
        <button type="submit" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
        <div className="links"><Link to="/forgot-password">Forgot password?</Link><Link to="/register">Create account</Link></div>
        <div className="links"><Link to="/about">About FixTrack</Link></div>
      </form>
    </div>
  );
}
