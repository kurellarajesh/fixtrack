import { logger } from "../../utils/logger";
import { runSlaSweep, type SweepResult } from "./sla.sweep";

/**
 * Runs the sweep on a timer. A run that is still going when the next tick arrives makes the tick skip, so sweeps never
 * overlap. The timer does not keep the process alive on its own.
 */
export function startSlaScheduler(intervalSeconds: number, sweep: (now: Date) => Promise<SweepResult> = runSlaSweep) {
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await sweep(new Date());
    } catch (err) {
      logger.error({ err }, "SLA sweep crashed"); // the next tick will try again
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => void tick(), intervalSeconds * 1000);
  timer.unref();
  void tick(); // do not wait a whole interval after a restart
  return { stop: () => clearInterval(timer), tick };
}
