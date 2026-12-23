import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticate } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { toUserDto } from "../users/user.types";
import { userRepository } from "../users/user.repository";
import { changePasswordSchema, forgotPasswordSchema, loginSchema, refreshSchema, registerSchema, resetPasswordSchema } from "./auth.schemas";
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

  router.post("/forgot-password", limiter, validate({ body: forgotPasswordSchema }), async (req, res) => {
    await authService.forgotPassword(req.body.email);
    // The same answer whether or not the email has an account.
    res.json({ message: "If an account exists for that email, a reset link has been sent." });
  });

  router.post("/reset-password", limiter, validate({ body: resetPasswordSchema }), async (req, res) => {
    await authService.resetPassword(req.body.token, req.body.newPassword);
    res.json({ message: "Password has been reset. You can now sign in." });
  });

  router.post("/change-password", authenticate, validate({ body: changePasswordSchema }), async (req, res) => {
    res.json(await authService.changePassword(req.user!.id, req.body.currentPassword, req.body.newPassword));
  });

  router.get("/me", authenticate, async (req, res) => {
    const user = await userRepository.findById(req.user!.id);
    res.json(toUserDto(user!));
  });

  return router;
}
