import type { Priority, SlaDisplay, Status } from "../api/types";

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "-";
  return new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

/** 150 -> "2h 30m", -90 -> "1h 30m overdue". */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return "-";
  const abs = Math.abs(minutes);
  const d = Math.floor(abs / 1440);
  const h = Math.floor((abs % 1440) / 60);
  const m = abs % 60;
  const text = [d && `${d}d`, h && `${h}h`, (m || (!d && !h)) && `${m}m`].filter(Boolean).join(" ");
  return minutes < 0 ? `${text} overdue` : text;
}

export const STATUS_LABELS: Record<Status, string> = {
  SUBMITTED: "Submitted", ASSIGNED: "Assigned", IN_PROGRESS: "In progress", ON_HOLD: "On hold",
  RESOLVED: "Resolved", CLOSED: "Closed", CANCELLED: "Cancelled",
};
export const PRIORITY_LABELS: Record<Priority, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", CRITICAL: "Critical" };
export const SLA_LABELS: Record<SlaDisplay, string> = {
  ON_TRACK: "On track", AT_RISK: "At risk", BREACHED: "Breached", MET: "Met", PAUSED: "Paused", NOT_APPLICABLE: "n/a",
};

export const statusTone = (s: Status): string => ({ SUBMITTED: "info", ASSIGNED: "info", IN_PROGRESS: "warn", ON_HOLD: "", RESOLVED: "ok", CLOSED: "ok", CANCELLED: "" })[s];
export const priorityTone = (p: Priority): string => ({ LOW: "", MEDIUM: "info", HIGH: "warn", CRITICAL: "crit" })[p];
export const slaTone = (s: SlaDisplay): string => ({ ON_TRACK: "ok", AT_RISK: "warn", BREACHED: "bad", MET: "ok", PAUSED: "", NOT_APPLICABLE: "" })[s];
