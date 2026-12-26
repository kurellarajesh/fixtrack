import "dotenv/config";
import { z } from "zod";

// z.coerce.boolean() would treat the string "false" as true, so parse booleans explicitly.
const bool = (fallback: boolean) =>
  z.enum(["true", "false"]).default(fallback ? "true" : "false").transform((v) => v === "true");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  DB_HOST: z.string().default("127.0.0.1"),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().default(""),
  DB_NAME: z.string().min(1),
  // MySQL 8 logs in with caching_sha2_password. Over a connection without TLS the client must be told it may fetch
  // the server's public key, which is only safe on a trusted network. Use it for local development; use DB_SSL elsewhere.
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: bool(false),
  DB_SSL: bool(false),

  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30), // per IP per 15 minutes, on login/register/forgot
  JWT_ACCESS_MINUTES: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().positive().default(7),

  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  FRONTEND_URL: z.string().default("http://localhost:5173"),

  SMTP_HOST: z.string().default(""),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().default(""),
  SMTP_PASSWORD: z.string().default(""),
  MAIL_FROM: z.string().default("FixTrack <no-reply@fixtrack.local>"),

  CHATBOT_PROVIDER: z.enum(["echo", "ollama"]).default("echo"),
  OLLAMA_URL: z.string().default("http://127.0.0.1:11434"),
  OLLAMA_MODEL: z.string().default("gemma3"),
  CHATBOT_HISTORY_LIMIT: z.coerce.number().int().min(0).max(50).default(10), // earlier messages sent to the model as context
  CHATBOT_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  CHAT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20), // questions per minute per IP

  SLA_SWEEP_SECONDS: z.coerce.number().int().positive().default(60),
});

export type Env = z.infer<typeof schema>;

/** Parse and validate configuration. Throws one readable message listing every problem. */
export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid configuration. Fix your .env file:\n${problems}`);
  }
  return result.data;
}

export const env: Env = parseEnv(process.env);
