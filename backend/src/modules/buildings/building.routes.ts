import { Router } from "express";
import { authenticate, requireRole } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { buildingIdParams, createBuildingSchema, listBuildingsQuery, updateBuildingSchema } from "./building.schemas";
import { buildingService } from "./building.service";

export function buildingRoutes() {
  const router = Router();
  router.use(authenticate);

  // A short reference list, so it returns a plain array instead of a paginated page.
  router.get("/", validate({ query: listBuildingsQuery }), async (req, res) => {
    const { includeInactive } = req.query as { includeInactive?: boolean };
    // Only managers and admins may see deactivated buildings; everyone else just gets the active ones.
    const canSeeInactive = req.user!.role === "ADMIN" || req.user!.role === "MANAGER";
    res.json(await buildingService.list(Boolean(includeInactive) && canSeeInactive));
  });

  router.post("/", requireRole("ADMIN"), validate({ body: createBuildingSchema }), async (req, res) => {
    res.status(201).json(await buildingService.create(req.body));
  });

  router.patch("/:id", requireRole("ADMIN"), validate({ params: buildingIdParams, body: updateBuildingSchema }), async (req, res) => {
    res.json(await buildingService.update(Number(req.params.id), req.body));
  });

  return router;
}
