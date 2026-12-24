import { describe, expect, it } from "vitest";
import { addMinutes, computeDeadlines, isBreached, minutesRemaining, shiftDeadlines, slaState } from "../src/modules/sla/sla.calculator";

const t0 = new Date("2026-03-02T09:00:00.000Z");
const targets = { responseMinutes: 120, resolutionMinutes: 24 * 60 };

describe("SLA calculator", () => {
  it("computes both deadlines from the creation time", () => {
    const d = computeDeadlines(t0, targets);
    expect(d.responseDueAt.toISOString()).toBe("2026-03-02T11:00:00.000Z");
    expect(d.resolutionDueAt.toISOString()).toBe("2026-03-03T09:00:00.000Z");
  });

  it("does not mutate its inputs", () => {
    const before = t0.getTime();
    computeDeadlines(t0, targets);
    addMinutes(t0, 5);
    expect(t0.getTime()).toBe(before);
  });

  it("shifts both deadlines later by the time spent on hold", () => {
    const shifted = shiftDeadlines(computeDeadlines(t0, targets), 90 * 60_000);
    expect(shifted.responseDueAt.toISOString()).toBe("2026-03-02T12:30:00.000Z");
    expect(shifted.resolutionDueAt.toISOString()).toBe("2026-03-03T10:30:00.000Z");
  });

  it("ignores a negative pause (clock skew) instead of moving deadlines earlier", () => {
    const d = computeDeadlines(t0, targets);
    expect(shiftDeadlines(d, -5000)).toEqual(d);
  });

  it("reports minutes remaining, negative once overdue", () => {
    const due = addMinutes(t0, 60);
    expect(minutesRemaining(t0, due)).toBe(60);
    expect(minutesRemaining(addMinutes(t0, 61), due)).toBe(-1);
  });

  it("is breached only strictly after the deadline", () => {
    const due = addMinutes(t0, 60);
    expect(isBreached(due, due)).toBe(false);
    expect(isBreached(new Date(due.getTime() + 1), due)).toBe(true);
  });

  it("classifies ON_TRACK, AT_RISK (last 20%) and BREACHED", () => {
    const due = addMinutes(t0, 100);
    expect(slaState(addMinutes(t0, 10), t0, due)).toBe("ON_TRACK");
    expect(slaState(addMinutes(t0, 79), t0, due)).toBe("ON_TRACK");
    expect(slaState(addMinutes(t0, 81), t0, due)).toBe("AT_RISK");
    expect(slaState(addMinutes(t0, 101), t0, due)).toBe("BREACHED");
  });
});
