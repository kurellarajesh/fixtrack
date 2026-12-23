import { conflict, unauthorized } from "../../utils/errors";
import { logger } from "../../utils/logger";
import { userRepository } from "../users/user.repository";
import { toUserDto, type UserDto } from "../users/user.types";
import { DUMMY_HASH, hashPassword, verifyPassword } from "./password";
import { refreshTokens, signAccessToken } from "./token.service";

export interface Session {
  accessToken: string;
  refreshToken: string;
  expiresIn: number; // seconds until the access token expires
  user: UserDto;
}

const INVALID_LOGIN = "Incorrect email or password.";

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
   * Exchange a refresh token for a new pair. The old token is revoked (rotation). If an already-used token shows
   * up again it was probably stolen, so every session of that user is ended.
   */
  async refresh(token: string): Promise<Session> {
    const row = await refreshTokens.find(token);
    if (!row) throw unauthorized("Invalid refresh token.");
    if (row.revoked_at) {
      await refreshTokens.revokeAllForUser(row.user_id);
      logger.warn({ userId: row.user_id }, "Refresh token reuse detected; all sessions revoked");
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
};

