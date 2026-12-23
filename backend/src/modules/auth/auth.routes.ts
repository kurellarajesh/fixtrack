import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticate } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { toUserDto } from "../users/user.types";
import { userRepository } from "../users/user.repository";
import { loginSchema, refreshSchema, registerSchema } from "./auth.schemas";
import { authService } from "./auth.service";

export function authRoutes(options: { rateLimitMax: number }) {
  const router = Router();

  // Slows down password guessing and mass sign-ups from one address.
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: options.rateLimitMax,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "too_many_requests", message: "Too many attempts. Please try again later.", details: {} } });
    },
  });

  router.post("/register", limiter, validate({ body: registerSchema }), async (req, res) => {
    res.status(201).json(await authService.register(req.body));
  });

  router.post("/login", limiter, validate({ body: loginSchema }), async (req, res) => {
    res.json(await authService.login(req.body.email, req.body.password));
  });

  router.post("/refresh", validate({ body: refreshSchema }), async (req, res) => {
    res.json(await authService.refresh(req.body.refreshToken));
  });

  router.post("/logout", validate({ body: refreshSchema }), async (req, res) => {
    await authService.logout(req.body.refreshToken);
    res.status(204).end();
  });

  router.get("/me", authenticate, async (req, res) => {
    const user = await userRepository.findById(req.user!.id);
    res.json(toUserDto(user!));
  });

  return router;
}
