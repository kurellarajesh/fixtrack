import { Router } from "express";
import { z } from "zod";
import { authenticate, requireRole } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { PRIORITIES } from "./sla.defaults";
import { slaService } from "./sla.service";

const MAX_MINUTES = 365 * 24 * 60;
const minutes = z.number().int().min(1).max(MAX_MINUTES);

const priorityParams = z.object({ priority: z.enum(PRIORITIES) });
const updateSchema = z
  .object({ responseMinutes: minutes, resolutionMinutes: minutes })
  .refine((v) => v.resolutionMinutes > v.responseMinutes, { message: "Resolution time must be longer than response time.", path: ["resolutionMinutes"] });

export function slaRoutes() {
  const router = Router();
  router.use(authenticate);

  router.get("/", async (_req, res) => {
    res.json(await slaService.list());
  });

  router.put("/:priority", requireRole("ADMIN"), validate({ params: priorityParams, body: updateSchema }), async (req, res) => {
    res.json(await slaService.update(req.params.priority as (typeof PRIORITIES)[number], req.body));
  });

  return router;
}
