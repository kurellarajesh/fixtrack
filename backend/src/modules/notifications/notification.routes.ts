import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { paginationQuery } from "../../utils/pagination";
import { notificationService } from "./notification.service";

const listQuery = paginationQuery.extend({ unreadOnly: z.enum(["true", "false"]).transform((v) => v === "true").default(false) });
const idParams = z.object({ id: z.coerce.number().int().positive() });

export function notificationRoutes() {
  const router = Router();
  router.use(authenticate);

  router.get("/", validate({ query: listQuery }), async (req, res) => {
    const q = req.query as unknown as z.infer<typeof listQuery>;
    res.json(await notificationService.list(req.user!.id, q));
  });

  router.get("/unread-count", async (req, res) => {
    res.json({ count: await notificationService.unreadCount(req.user!.id) });
  });

  router.post("/read-all", async (req, res) => {
    res.json({ updated: await notificationService.markAllRead(req.user!.id) });
  });

  router.post("/:id/read", validate({ params: idParams }), async (req, res) => {
    await notificationService.markRead(req.user!.id, Number(req.params.id));
    res.status(204).end();
  });

  return router;
}
