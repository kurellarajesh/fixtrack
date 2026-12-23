import { env } from "../../config/env";
import { db } from "../../db/knex";
import { badRequest, conflict, unauthorized } from "../../utils/errors";
import { sendMail } from "../../utils/mailer";
import { logger } from "../../utils/logger";
import { userRepository } from "../users/user.repository";
import { toUserDto, type UserDto } from "../users/user.types";
import { DUMMY_HASH, hashPassword, verifyPassword } from "./password";
import { randomToken, refreshTokens, sha256, signAccessToken } from "./token.service";

export interface Session {
  accessToken: string;
  refreshToken: string;
  expiresIn: number; // seconds until the access token expires
  user: UserDto;
}

const INVALID_LOGIN = "Incorrect email or password.";
const RESET_TTL_MS = 60 * 60 * 1000; // reset links work for one hour

async function startSession(user: Parameters<typeof toUserDto>[0]): Promise<Session> {
  const access = signAccessToken(user);
  const refresh = await refreshTokens.issue(user.id);
  return { accessToken: access.token, refreshToken: refresh.token, expiresIn: access.expiresIn, user: toUserDto(user) };
}

export const authService = {
  /** Self-registration always creates a REQUESTER. Only an admin can grant other roles. */
  async register(input: { email: string; password: string; firstName: string; lastName?: string; phone?: string }): Promise<UserDto> {
    if (await userRepository.findByEmail(input.email)) throw conflict("An account with this email already exists.");
    try {
      const user = await userRepository.create({ ...input, passwordHash: await hashPassword(input.password), role: "REQUESTER" });
      logger.info({ userId: user.id }, "User registered");
      return toUserDto(user);
    } catch (err) {
      // Two people registering the same email at once: the unique index decides.
      if ((err as { code?: string }).code === "ER_DUP_ENTRY") throw conflict("An account with this email already exists.");
      throw err;
    }
  },

  async login(email: string, password: string): Promise<Session> {
    const user = await userRepository.findByEmail(email);
    // Always run bcrypt, and give one message for every failure, so attackers learn nothing about which emails exist.
    const ok = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok || !user.is_active) throw unauthorized(INVALID_LOGIN);
    logger.info({ userId: user.id }, "User logged in");
    return startSession(user);
  },

  /**
   * Exchange a refresh token for a new pair. The old token is revoked (rotation). If an already-rotated token shows
   * up again it was probably stolen, so every session of that user is ended.
   */
  async refresh(token: string): Promise<Session> {
    const row = await refreshTokens.find(token);
    if (!row) throw unauthorized("Invalid refresh token.");
    if (row.revoked_at) {
      // Only a token that was already ROTATED (it has a successor) signals theft: two parties hold copies of it.
      // A token revoked by logout or a password change is simply invalid and must not end the user's other sessions.
      if (row.replaced_by_id !== null) {
        await refreshTokens.revokeAllForUser(row.user_id);
        logger.warn({ userId: row.user_id }, "Refresh token reuse detected; all sessions revoked");
      }
      throw unauthorized("Invalid refresh token.");
    }
    if (row.expires_at.getTime() <= Date.now()) throw unauthorized("Refresh token has expired.");

    const user = await userRepository.findById(row.user_id);
    if (!user || !user.is_active) throw unauthorized("Account is not active.");

    const session = await startSession(user);
    const newRow = await refreshTokens.find(session.refreshToken);
    await refreshTokens.revoke(row.id, newRow?.id ?? null);
    return session;
  },

  /** Logging out twice, or with an unknown token, is harmless. */
  async logout(token: string): Promise<void> {
    const row = await refreshTokens.find(token);
    if (row) await refreshTokens.revoke(row.id);
  },

  /**
   * Always succeeds from the caller's point of view, so the endpoint cannot be used to find out which emails have accounts.
   * Asking again invalidates the previous link.
   */
  async forgotPassword(email: string): Promise<void> {
    const user = await userRepository.findByEmail(email);
    if (!user || !user.is_active) {
      logger.info("Password reset requested for an unknown or inactive account");
      return;
    }
    const token = randomToken();
    await db.transaction(async (trx) => {
      await trx("password_resets").where({ user_id: user.id }).whereNull("used_at").update({ used_at: new Date() });
      await trx("password_resets").insert({
        user_id: user.id,
        token_hash: sha256(token),
        expires_at: new Date(Date.now() + RESET_TTL_MS),
      });
    });
    const link = `${env.FRONTEND_URL}/reset-password?token=${token}`;
    await sendMail({
      to: user.email,
      subject: "Reset your FixTrack password",
      text: `Hi ${user.first_name},\n\nUse this link to choose a new password. It works once and expires in 1 hour:\n\n${link}\n\nIf you did not ask for this, you can ignore this email.`,
    });
  },

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const invalid = () => badRequest("This reset link is invalid or has expired.", [{ field: "token", message: "This reset link is invalid or has expired." }]);
    const row = await db("password_resets").where({ token_hash: sha256(token) }).whereNull("used_at").first();
    if (!row || row.expires_at.getTime() <= Date.now()) throw invalid();
    const user = await userRepository.findById(row.user_id);
    if (!user || !user.is_active) throw invalid();

    const passwordHash = await hashPassword(newPassword);
    await db.transaction(async (trx) => {
      // Claim the link inside the transaction so two simultaneous requests cannot both use it.
      const claimed = await trx("password_resets").where({ id: row.id }).whereNull("used_at").update({ used_at: new Date() });
      if (claimed === 0) throw invalid();
      await userRepository.setPassword(user.id, passwordHash, trx);
      await refreshTokens.revokeAllForUser(user.id, trx); // everyone is signed out, including whoever knew the old password
    });
    logger.info({ userId: user.id }, "Password reset");
  },

  /** Signs the user out everywhere else and returns a fresh session so this device stays signed in. */
  async changePassword(userId: number, currentPassword: string, newPassword: string): Promise<Session> {
    const user = (await userRepository.findById(userId))!;
    if (!(await verifyPassword(currentPassword, user.password_hash))) {
      throw badRequest("Current password is incorrect.", [{ field: "currentPassword", message: "Current password is incorrect." }]);
    }
    if (currentPassword === newPassword) {
      throw badRequest("New password must be different from the current password.", [{ field: "newPassword", message: "New password must be different from the current password." }]);
    }
    const passwordHash = await hashPassword(newPassword);
    await db.transaction(async (trx) => {
      await userRepository.setPassword(user.id, passwordHash, trx);
      await refreshTokens.revokeAllForUser(user.id, trx);
    });
    logger.info({ userId }, "Password changed");
    return startSession(user);
  },
};
