import type { RequestHandler } from "express";
import { verifyAccessToken } from "../modules/auth/token.service";
import { userRepository } from "../modules/users/user.repository";
import type { Role } from "../modules/users/user.types";
import { forbidden, unauthorized } from "../utils/errors";

/**
 * Requires a valid access token. The user is re-read from the database on every request, so a deactivated account or a
 * changed role takes effect immediately instead of waiting for the token to expire.
 */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) throw unauthorized();
  const claims = verifyAccessToken(header.slice(7));
  const user = await userRepository.findById(Number(claims.sub));
  if (!user || !user.is_active) throw unauthorized("Account is not active.");
  req.user = { id: user.id, email: user.email, role: user.role, firstName: user.first_name, lastName: user.last_name };
  next();
};

/** Allows only the listed roles. Use after `authenticate`. */
export const requireRole = (...roles: Role[]): RequestHandler => (req, _res, next) => {
  if (!req.user) throw unauthorized();
  if (!roles.includes(req.user.role)) throw forbidden();
  next();
};
