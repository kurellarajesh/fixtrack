import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage } from "../api/client";
import Alert from "../components/Alert";
import FormField from "../components/FormField";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { data } = await api.post<{ message: string }>("/auth/forgot-password", { email: email.trim() });
      setDone(data.message); // the API answers identically whether or not the account exists
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <form className="card auth-card" onSubmit={submit}>
        <h1>Forgot your password?</h1>
        <p className="muted">Enter your email and we will send you a reset link.</p>
        <Alert kind="success">{done}</Alert>
        <Alert>{error}</Alert>
        <FormField label="Email" name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <button type="submit" disabled={busy || Boolean(done)}>{busy ? "Sending..." : "Send reset link"}</button>
        <div className="links"><Link to="/login">Back to sign in</Link></div>
      </form>
    </div>
  );
}
