import bcrypt from "bcryptjs";
import { z } from "zod";
import { env } from "../../config/env";

export const hashPassword = (plain: string) => bcrypt.hash(plain, env.BCRYPT_ROUNDS);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

// A hash to compare against when the email is unknown, so "no such user" takes as long as "wrong password".
export const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", env.BCRYPT_ROUNDS);

const COMMON = new Set([
  "password", "password1", "password123", "12345678", "123456789", "1234567890", "qwerty123", "qwertyuiop",
  "letmein123", "welcome123", "admin123", "iloveyou1", "abc12345", "changeme123", "11111111", "00000000",
]);

/** bcrypt only reads the first 72 bytes, so longer passwords are rejected instead of being silently truncated. */
export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .refine((p) => Buffer.byteLength(p, "utf8") <= 72, "Password must be at most 72 bytes.")
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), "Password must contain at least one letter and one number.")
  .refine((p) => !COMMON.has(p.toLowerCase()), "This password is too common.");
