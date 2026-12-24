export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type Priority = (typeof PRIORITIES)[number];

/** Default targets, in minutes. An admin can change them. */
export const DEFAULT_SLA: Record<Priority, { responseMinutes: number; resolutionMinutes: number }> = {
  CRITICAL: { responseMinutes: 30, resolutionMinutes: 4 * 60 },
  HIGH: { responseMinutes: 2 * 60, resolutionMinutes: 24 * 60 },
  MEDIUM: { responseMinutes: 8 * 60, resolutionMinutes: 3 * 24 * 60 },
  LOW: { responseMinutes: 24 * 60, resolutionMinutes: 7 * 24 * 60 },
};
