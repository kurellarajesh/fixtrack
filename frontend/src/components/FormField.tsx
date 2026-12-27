import type { InputHTMLAttributes, ReactNode } from "react";

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
  /** Pass a <select> or <textarea> instead of the default input. */
  children?: ReactNode;
}

export default function FormField({ label, error, hint, children, ...inputProps }: Props) {
  const id = inputProps.id || inputProps.name;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children ?? <input id={id} aria-invalid={Boolean(error)} {...inputProps} />}
      {hint && !error && <div className="hint">{hint}</div>}
      {error && <div className="err" role="alert">{error}</div>}
    </div>
  );
}
