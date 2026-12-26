import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { authenticate } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { chatService } from "./chat.service";

const askSchema = z.object({ message: z.string().trim().min(1, "Write a question first.").max(1000, "Please keep questions under 1000 characters.") });

export function chatRoutes(options: { rateLimitMax: number }) {
  const router = Router();
  router.use(authenticate);

  // Every question is a call to a language model, which is slow and costly, so it is limited per address.
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: options.rateLimitMax,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "too_many_requests", message: "You are asking too quickly. Please wait a moment.", details: {} } });
    },
  });

  router.post("/", limiter, validate({ body: askSchema }), async (req, res) => {
    res.json(await chatService.reply(req.user!.id, req.body.message));
  });

  router.get("/history", async (req, res) => {
    res.json(await chatService.history(req.user!.id));
  });

  router.delete("/history", async (req, res) => {
    await chatService.clear(req.user!.id);
    res.status(204).end();
  });

  return router;
}
