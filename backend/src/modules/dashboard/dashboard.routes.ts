import { Router } from "express";
import { authenticate } from "../../middleware/auth";
import { dashboardService } from "./dashboard.service";

export function dashboardRoutes() {
  const router = Router();
  router.use(authenticate);
  router.get("/", async (req, res) => {
    res.json(await dashboardService.summary(req.user!));
  });
  return router;
}
