import { Router } from "express";
import { authenticate, requireRole } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { toPage } from "../../utils/pagination";
import { adminUpdateUserSchema, listUsersQuery, updateProfileSchema, userIdParams, type ListUsersQuery } from "./user.schemas";
import { userRepository } from "./user.repository";
import { userService } from "./user.service";
import { toUserDto } from "./user.types";

export function userRoutes() {
  const router = Router();
  router.use(authenticate);

  router.patch("/me", validate({ body: updateProfileSchema }), async (req, res) => {
    res.json(await userService.updateProfile(req.user!.id, req.body));
  });

  // Managers need the list too, to pick a technician for a ticket.
  router.get("/", requireRole("ADMIN", "MANAGER"), validate({ query: listUsersQuery }), async (req, res) => {
    const q = req.query as unknown as ListUsersQuery;
    const { items, total } = await userRepository.list(q);
    res.json(toPage(items.map(toUserDto), total, q.page, q.pageSize));
  });

  router.patch("/:id", requireRole("ADMIN"), validate({ params: userIdParams, body: adminUpdateUserSchema }), async (req, res) => {
    res.json(await userService.adminUpdate(req.user!, Number(req.params.id), req.body));
  });

  return router;
}
