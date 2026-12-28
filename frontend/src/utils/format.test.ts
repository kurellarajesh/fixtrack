import { describe, expect, it } from "vitest";
import { formatMinutes, priorityTone, slaTone, statusTone } from "./format";

describe("formatMinutes", () => {
  it.each([
    [0, "0m"], [45, "45m"], [60, "1h"], [150, "2h 30m"], [1440, "1d"], [1500, "1d 1h"], [4320, "3d"],
    [-90, "1h 30m overdue"], [-5, "5m overdue"],
  ])("formats %i minutes as %s", (minutes, text) => expect(formatMinutes(minutes)).toBe(text));

  it("shows a dash when there is no value", () => {
    expect(formatMinutes(null)).toBe("-");
    expect(formatMinutes(undefined)).toBe("-");
  });
});

describe("tones", () => {
  it("colours the extremes sensibly", () => {
    expect(priorityTone("CRITICAL")).toBe("crit");
    expect(statusTone("CLOSED")).toBe("ok");
    expect(slaTone("BREACHED")).toBe("bad");
    expect(slaTone("AT_RISK")).toBe("warn");
  });
});
