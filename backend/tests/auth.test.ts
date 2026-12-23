import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { requireRole } from "../src/middleware/auth";
import { sha256 } from "../src/modules/auth/token.service";
import { resetDb } from "./helpers";

const app = createApp();
const PASSWORD = "Str0ng-Pass!42";
const creds = { email: "jane@example.com", password: PASSWORD, firstName: "Jane", lastName: "Doe" };

beforeEach(resetDb);
afterAll(closeDb);

const register = (over = {}) => request(app).post("/api/v1/auth/register").send({ ...creds, ...over });
const login = (email = creds.email, password = PASSWORD) => request(app).post("/api/v1/auth/login").send({ email, password });
async function session() {
  await register();
  return (await login()).body as { accessToken: string; refreshToken: string; user: { id: number } };
}

describe("register", () => {
  it("creates a REQUESTER and never returns the password hash", async () => {
    const res = await register({ role: "ADMIN" }); // a client can never choose its own role
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: "jane@example.com", firstName: "Jane", role: "REQUESTER", isActive: true });
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);
  });

  it("normalises the email and refuses a duplicate regardless of case", async () => {
    await register({ email: "  Jane@Example.COM " });
    const dup = await register({ email: "JANE@example.com" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("conflict");
  });

  it.each([
    ["too short", "a1b2c3"],
    ["no number", "onlyletters"],
    ["no letter", "12345678901"],
    ["too common", "password123"],
    ["over 72 bytes", "a1".repeat(40)],
  ])("rejects a weak password: %s", async (_why, password) => {
    const res = await register({ password });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe("password");
  });

  it("validates the other fields", async () => {
    const res = await register({ email: "not-an-email", firstName: "  " });
    expect(res.body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(["email", "firstName"]);
  });

  it("stores a bcrypt hash, not the password", async () => {
    await register();
    const row = await db("users").first();
    expect(row.password_hash).toMatch(/^\$2[aby]\$/);
    expect(row.password_hash).not.toContain(PASSWORD);
  });
});

describe("login", () => {
  it("returns tokens and the user; the access token carries id and role", async () => {
    await register();
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body.expiresIn).toBe(900);
    expect(res.body.user.email).toBe("jane@example.com");
    const claims = jwt.decode(res.body.accessToken) as { sub: string; role: string };
    expect(claims).toMatchObject({ sub: String(res.body.user.id), role: "REQUESTER" });
  });

  it("stores only a hash of the refresh token", async () => {
    await register();
    const { body } = await login();
    const row = await db("refresh_tokens").first();
    expect(row.token_hash).toBe(sha256(body.refreshToken));
    expect(row.token_hash).not.toBe(body.refreshToken);
  });

  it("gives the same answer for a wrong password, an unknown email and a deactivated account", async () => {
    await register();
    const wrong = await login(creds.email, "Wrong-pass-1");
    const unknown = await login("nobody@example.com", PASSWORD);
    await db("users").update({ is_active: 0 });
    const inactive = await login();
    for (const res of [wrong, unknown, inactive]) {
      expect(res.status).toBe(401);
      expect(res.body.error.message).toBe("Incorrect email or password.");
    }
  });

  it("is case-insensitive on the email", async () => {
    await register();
    expect((await login("JANE@EXAMPLE.COM")).status).toBe(200);
  });
});

describe("refresh tokens", () => {
  it("rotates: the old token stops working and a new pair is issued", async () => {
    const s = await session();
    const res = await request(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken });
    expect(res.status).toBe(200);
    expect(res.body.refreshToken).not.toBe(s.refreshToken);
    const rows = await db("refresh_tokens").orderBy("id");
    expect(rows[0].revoked_at).not.toBeNull();
    expect(rows[0].replaced_by_id).toBe(rows[1].id);
    expect(rows[1].revoked_at).toBeNull();
  });

  it("detects reuse of an old token and ends every session of that user", async () => {
    const s = await session();
    const rotated = (await request(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken })).body;
    const reuse = await request(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken });
    expect(reuse.status).toBe(401);
    // The legitimate, newer token is revoked too, because we cannot tell who holds which copy.
    const after = await request(app).post("/api/v1/auth/refresh").send({ refreshToken: rotated.refreshToken });
    expect(after.status).toBe(401);
  });

  it("does NOT end other sessions when a token that was merely logged out is presented again", async () => {
    await register();
    const phone = (await login()).body;
    const laptop = (await login()).body;
    await request(app).post("/api/v1/auth/logout").send({ refreshToken: phone.refreshToken });
    expect((await request(app).post("/api/v1/auth/refresh").send({ refreshToken: phone.refreshToken })).status).toBe(401);
    expect((await request(app).post("/api/v1/auth/refresh").send({ refreshToken: laptop.refreshToken })).status).toBe(200);
  });

  it("rejects unknown and expired tokens", async () => {
    const s = await session();
    expect((await request(app).post("/api/v1/auth/refresh").send({ refreshToken: "nonsense" })).status).toBe(401);
    await db("refresh_tokens").update({ expires_at: new Date(Date.now() - 1000) });
    const res = await request(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/expired/);
  });

  it("refuses to refresh a deactivated account", async () => {
    const s = await session();
    await db("users").update({ is_active: 0 });
    expect((await request(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken })).status).toBe(401);
  });

  it("requires the refreshToken field", async () => {
    expect((await request(app).post("/api/v1/auth/refresh").send({})).status).toBe(400);
  });
});

describe("logout", () => {
  it("revokes the refresh token, and doing it twice is harmless", async () => {
    const s = await session();
    expect((await request(app).post("/api/v1/auth/logout").send({ refreshToken: s.refreshToken })).status).toBe(204);
    expect((await request(app).post("/api/v1/auth/logout").send({ refreshToken: s.refreshToken })).status).toBe(204);
    expect((await request(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken })).status).toBe(401);
  });

  it("accepts an unknown token without error", async () => {
    expect((await request(app).post("/api/v1/auth/logout").send({ refreshToken: "never-issued" })).status).toBe(204);
  });
});

describe("authentication middleware", () => {
  const me = (token?: string) => request(app).get("/api/v1/auth/me").set(token ? { Authorization: `Bearer ${token}` } : {});

  it("serves the profile for a valid token", async () => {
    const s = await session();
    const res = await me(s.accessToken);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe("jane@example.com");
  });

  it("rejects a missing, garbage, wrongly-signed or alg=none token", async () => {
    const s = await session();
    expect((await me()).status).toBe(401);
    expect((await me("garbage")).status).toBe(401);
    const forged = jwt.sign({ role: "ADMIN" }, "another-secret-another-secret-123456", { subject: String(s.user.id) });
    expect((await me(forged)).status).toBe(401);
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${Buffer.from(`{"sub":"${s.user.id}","role":"ADMIN"}`).toString("base64url")}.`;
    expect((await me(none)).status).toBe(401);
  });

  it("rejects an expired token", async () => {
    const s = await session();
    const expired = jwt.sign({ role: "REQUESTER" }, process.env.JWT_SECRET!, { subject: String(s.user.id), expiresIn: -10 });
    expect((await me(expired)).status).toBe(401);
  });

  it("stops accepting the token as soon as the account is deactivated", async () => {
    const s = await session();
    await db("users").update({ is_active: 0 });
    expect((await me(s.accessToken)).status).toBe(401);
  });

  it("uses the role stored in the database, not the one inside the token", async () => {
    const s = await session();
    await db("users").update({ role: "MANAGER" });
    expect((await me(s.accessToken)).body.role).toBe("MANAGER");
  });
});

describe("requireRole", () => {
  const run = (role: string | undefined, allowed: ("ADMIN" | "MANAGER")[]) => {
    let outcome: unknown = "passed";
    const req = { user: role ? { role } : undefined } as never;
    requireRole(...allowed)(req, {} as never, ((err?: unknown) => { if (err) outcome = err; }) as never);
    return outcome;
  };
  const attempt = (role: string | undefined, allowed: ("ADMIN" | "MANAGER")[]) => {
    try { return run(role, allowed); } catch (e) { return (e as { status: number }).status; }
  };

  it("allows listed roles, forbids others, and requires a user", () => {
    expect(attempt("ADMIN", ["ADMIN", "MANAGER"])).toBe("passed");
    expect(attempt("MANAGER", ["ADMIN", "MANAGER"])).toBe("passed");
    expect(attempt("REQUESTER", ["ADMIN", "MANAGER"])).toBe(403);
    expect(attempt(undefined, ["ADMIN"])).toBe(401);
  });
});

describe("rate limiting", () => {
  it("answers 429 after too many attempts from one address", async () => {
    const limited = createApp({ authRateLimitMax: 3 });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await request(limited).post("/api/v1/auth/login").send({ email: "x@example.com", password: "Whatever-1" })).status);
    expect(statuses).toEqual([401, 401, 401, 429, 429]);
  });
});
