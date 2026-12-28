import { useState, type FormEvent } from "react";

interface Props {
  label: string;
  submitLabel: string;
  /** When false the reason may be left empty. */
  required?: boolean;
  danger?: boolean;
  onSubmit(text: string): Promise<void> | void;
  onCancel(): void;
}

/** A small inline form that collects a written reason or note. */
export default function ReasonForm({ label, submitLabel, required = true, danger = false, onSubmit, onCancel }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onSubmit(text.trim());
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <div className="field">
        <label htmlFor="reason">{label}</label>
        <textarea id="reason" rows={2} required={required} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="row">
        <button type="submit" className={danger ? "danger" : ""} disabled={busy || (required && !text.trim())}>{submitLabel}</button>
        <button type="button" className="secondary" onClick={onCancel}>Back</button>
      </div>
    </form>
  );
}
