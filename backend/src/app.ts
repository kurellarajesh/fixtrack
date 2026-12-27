import cors from "cors";
import express from "express";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { pinoHttp } from "pino-http";
import { env } from "./config/env";
import { openApiDocument } from "./docs/openapi";
import { db } from "./db/knex";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { authRoutes } from "./modules/auth/auth.routes";
import { buildingRoutes } from "./modules/buildings/building.routes";
import { chatRoutes } from "./modules/chatbot/chat.routes";
import { dashboardRoutes } from "./modules/dashboard/dashboard.routes";
import { notificationRoutes } from "./modules/notifications/notification.routes";
import { slaRoutes } from "./modules/sla/sla.routes";
import { workOrderRoutes } from "./modules/workOrders/workOrder.routes";
import { userRoutes } from "./modules/users/user.routes";
import { logger } from "./utils/logger";

export interface AppOptions {
  authRateLimitMax?: number;
  chatRateLimitMax?: number;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  app.disable("x-powered-by");

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN.split(",").map((o) => o.trim()), credentials: false }));
  app.use(pinoHttp({ logger }));
  app.use(express.json({ limit: "100kb" }));

  // Interactive documentation and the raw OpenAPI description.
  app.get("/api/openapi.json", (_req, res) => {
    res.json(openApiDocument);
  });
  app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openApiDocument as never, { customSiteTitle: "FixTrack API" }));

  const api = express.Router();
  api.get("/health", async (_req, res) => {
    try {
      await db.raw("select 1");
      res.json({ status: "ok", service: "fixtrack-api", database: "ok" });
    } catch {
      res.status(503).json({ status: "error", service: "fixtrack-api", database: "unreachable" });
    }
  });
  api.use("/auth", authRoutes({ rateLimitMax: options.authRateLimitMax ?? env.AUTH_RATE_LIMIT_MAX }));
  api.use("/users", userRoutes());
  api.use("/buildings", buildingRoutes());
  api.use("/sla-policies", slaRoutes());
  api.use("/work-orders", workOrderRoutes());
  api.use("/notifications", notificationRoutes());
  api.use("/dashboard", dashboardRoutes());
  api.use("/chat", chatRoutes({ rateLimitMax: options.chatRateLimitMax ?? env.CHAT_RATE_LIMIT_MAX }));
  app.use("/api/v1", api);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
