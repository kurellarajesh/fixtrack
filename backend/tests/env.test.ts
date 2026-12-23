import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env";

const valid = { DB_USER: "u", DB_NAME: "n", JWT_SECRET: "x".repeat(32) };

describe("parseEnv", () => {
  it("applies defaults and coerces numbers", () => {
    const env = parseEnv({ ...valid, PORT: "5000" });
    expect(env.PORT).toBe(5000);
    expect(env.DB_HOST).toBe("127.0.0.1");
    expect(env.JWT_ACCESS_MINUTES).toBe(15);
    expect(env.CHATBOT_PROVIDER).toBe("echo");
  });

  it("parses booleans correctly: the string \"false\" must be false", () => {
    expect(parseEnv(valid).DB_ALLOW_PUBLIC_KEY_RETRIEVAL).toBe(false);
    expect(parseEnv({ ...valid, DB_ALLOW_PUBLIC_KEY_RETRIEVAL: "true" }).DB_ALLOW_PUBLIC_KEY_RETRIEVAL).toBe(true);
    expect(parseEnv({ ...valid, DB_SSL: "false" }).DB_SSL).toBe(false);
    expect(() => parseEnv({ ...valid, DB_SSL: "yes" })).toThrow(/DB_SSL/);
  });

  it("fails fast with one message listing every problem", () => {
    expect(() => parseEnv({ JWT_SECRET: "short" })).toThrowError(/DB_USER[\s\S]*DB_NAME[\s\S]*JWT_SECRET must be at least 32/);
  });

  it("rejects unknown enum values", () => {
    expect(() => parseEnv({ ...valid, CHATBOT_PROVIDER: "gpt" })).toThrow(/CHATBOT_PROVIDER/);
  });
});
