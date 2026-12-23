import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import type { Knex } from "knex";
import { db } from "../../db/knex";
import { unauthorized } from "../../utils/errors";
import type { Role } from "../users/user.types";

export const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
export const randomToken = () => crypto.randomBytes(48).toString("base64url");

export interface AccessClaims {
  sub: string;
  role: Role;
}

export function signAccessToken(user: { id: number; role: Role }): { token: string; expiresIn: number } {
  const expiresIn = env.JWT_ACCESS_MINUTES * 60;
  const token = jwt.sign({ role: user.role }, env.JWT_SECRET, { subject: String(user.id), expiresIn, algorithm: "HS256" });
  return { token, expiresIn };
}

export function verifyAccessToken(token: string): AccessClaims {
  try {
    // The algorithm is pinned, so a forged token using "alg: none" or another algorithm is rejected.
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
    if (typeof payload === "string" || !payload.sub) throw new Error("bad payload");
    return payload as AccessClaims;
  } catch {
    throw unauthorized("Invalid or expired token.");
  }
}

interface RefreshRow {
  id: number;
  user_id: number;
  token_hash: string;
  expires_at: Date;
  revoked_at: Date | null;
  replaced_by_id: number | null;
}

export const refreshTokens = {
  /** Create and store a new refresh token. Only its hash is saved. */
  async issue(userId: number): Promise<{ token: string; id: number }> {
    const token = randomToken();
    const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 24 * 3600 * 1000);
    const [id] = await db("refresh_tokens").insert({ user_id: userId, token_hash: sha256(token), expires_at: expiresAt });
    return { token, id: id as number };
  },

  async find(token: string): Promise<RefreshRow | undefined> {
    return db<RefreshRow>("refresh_tokens").where({ token_hash: sha256(token) }).first();
  },

  async revoke(id: number, replacedById: number | null = null): Promise<void> {
    await db("refresh_tokens").where({ id }).whereNull("revoked_at").update({ revoked_at: new Date(), replaced_by_id: replacedById });
  },

  /** End every session of a user (password change, reuse detection). */
  async revokeAllForUser(userId: number, trx: Knex | Knex.Transaction = db): Promise<void> {
    await trx("refresh_tokens").where({ user_id: userId }).whereNull("revoked_at").update({ revoked_at: new Date() });
  },
};
