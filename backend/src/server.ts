import { createApp } from "./app";
import { env } from "./config/env";
import { startSlaScheduler } from "./modules/sla/sla.scheduler";
import { logger } from "./utils/logger";

const app = createApp();
const server = app.listen(env.PORT, () => {
  logger.info(`FixTrack API listening on http://localhost:${env.PORT}`);
});

const scheduler = startSlaScheduler(env.SLA_SWEEP_SECONDS);

function shutdown(signal: string) {
  logger.info(`${signal} received, shutting down`);
  scheduler.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
