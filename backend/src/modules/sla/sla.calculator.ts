/**
 * Pure SLA arithmetic: no database, no clock of its own. Everything takes `now` as a parameter, so it is deterministic
 * and trivial to test. Deadlines use calendar time (not business hours).
 */
export interface SlaTargets {
  responseMinutes: number;
  resolutionMinutes: number;
}

export interface Deadlines {
  responseDueAt: Date;
  resolutionDueAt: Date;
}

const MINUTE = 60_000;
export const addMinutes = (date: Date, minutes: number) => new Date(date.getTime() + minutes * MINUTE);

/** Deadlines for a ticket created at `createdAt`. */
export function computeDeadlines(createdAt: Date, targets: SlaTargets): Deadlines {
  return {
    responseDueAt: addMinutes(createdAt, targets.responseMinutes),
    resolutionDueAt: addMinutes(createdAt, targets.resolutionMinutes),
  };
}

/** While a ticket is ON_HOLD the clock is paused, so both deadlines move later by the time it spent on hold. */
export function shiftDeadlines(deadlines: Deadlines, pausedMs: number): Deadlines {
  const safe = Math.max(0, pausedMs);
  return {
    responseDueAt: new Date(deadlines.responseDueAt.getTime() + safe),
    resolutionDueAt: new Date(deadlines.resolutionDueAt.getTime() + safe),
  };
}

/** Whole minutes left until `due` (negative once it has passed). */
export const minutesRemaining = (now: Date, due: Date) => Math.floor((due.getTime() - now.getTime()) / MINUTE);

export const isBreached = (now: Date, due: Date) => now.getTime() > due.getTime();

export type SlaState = "ON_TRACK" | "AT_RISK" | "BREACHED";

/** AT_RISK means less than 20% of the total time allowed is left. */
export function slaState(now: Date, createdAt: Date, due: Date): SlaState {
  if (isBreached(now, due)) return "BREACHED";
  const total = due.getTime() - createdAt.getTime();
  const left = due.getTime() - now.getTime();
  return total > 0 && left / total < 0.2 ? "AT_RISK" : "ON_TRACK";
}
