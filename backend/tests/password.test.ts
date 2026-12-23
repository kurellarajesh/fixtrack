import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { outbox } from "../src/utils/mailer";
import { resetDb } from "./helpers";

const app = createApp();
const OLD = "Str0ng-Pass!42";
const NEW = "Brand-New-Pass#77";
const email = "jane@example.com";

beforeEach(async () => {
  await resetDb();
  outbox.length = 0;
  await request(app).post("/api/v1/auth/register").send({ email, password: OLD, firstName: "Jane" });
});
afterAll(closeDb);

const forgot = (e = email) => request(app).post("/api/v1/auth/forgot-password").send({ email: e });
const reset = (token: string, newPassword = NEW) => request(app).post("/api/v1/auth/reset-password").send({ token, newPassword });
const login = (password: string) => request(app).post("/api/v1/auth/login").send({ email, password });
const tokenFromMail = () => outbox.at(-1)!.text.match(/token=([\w-]+)/)![1]!;

describe("forgot password", () => {
  it("emails a one-hour link to a real account", async () => {
    const res = await forgot();
    expect(res.status).toBe(200);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.to).toBe(email);
    expect(outbox[0]!.text).toContain("http://localhost:5173/reset-password?token=");
    const row = await db("password_resets").first();
    const minutes = (row.expires_at.getTime() - Date.now()) / 60000;
    expect(minutes).toBeGreaterThan(58);
    expect(minutes).toBeLessThanOrEqual(60);
  });

  it("stores only a hash of the token", async () => {
    await forgot();
    expect((await db("password_resets").first()).token_hash).not.toContain(tokenFromMail());
  });

  it("answers identically for unknown and deactivated accounts, and sends nothing", async () => {
    const known = await forgot();
    outbox.length = 0;
    const unknown = await forgot("nobody@example.com");
    await db("users").update({ is_active: 0 });
    const inactive = await forgot();
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual(known.body);
    expect(inactive.body).toEqual(known.body);
    expect(outbox).toHaveLength(0);
  });

  it("invalidates the previous link when another is requested", async () => {
    await forgot();
    const first = tokenFromMail();
    await forgot();
    expect((await reset(first)).status).toBe(400);
    expect((await reset(tokenFromMail())).status).toBe(200);
  });

  it("validates the email", async () => {
    expect((await forgot("not-an-email")).status).toBe(400);
  });
});

describe("reset password", () => {
  it("sets the new password, and the link works only once", async () => {
    await forgot();
    const token = tokenFromMail();
    expect((await reset(token)).status).toBe(200);
    expect((await login(NEW)).status).toBe(200);
    expect((await login(OLD)).status).toBe(401);
    const again = await reset(token, "Another-Pass#88");
    expect(again.status).toBe(400);
    expect(again.body.error.details[0].field).toBe("token");
  });

  it("signs the user out everywhere", async () => {
    const session = (await login(OLD)).body;
    await forgot();
    await reset(tokenFromMail());
    expect((await request(app).post("/api/v1/auth/refresh").send({ refreshToken: session.refreshToken })).status).toBe(401);
  });

  it("rejects an expired or made-up link", async () => {
    await forgot();
    const token = tokenFromMail();
    await db("password_resets").update({ expires_at: new Date(Date.now() - 1000) });
    expect((await reset(token)).status).toBe(400);
    expect((await reset("made-up-token")).status).toBe(400);
  });

  it("keeps the link usable when the new password is too weak", async () => {
    await forgot();
    const token = tokenFromMail();
    const weak = await reset(token, "123");
    expect(weak.status).toBe(400);
    expect(weak.body.error.details[0].field).toBe("newPassword");
    expect((await reset(token)).status).toBe(200);
  });

  it("does not let two simultaneous requests both use one link", async () => {
    await forgot();
    const token = tokenFromMail();
    const results = await Promise.all([reset(token, "First-Pass#1234"), reset(token, "Second-Pass#5678")]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });
});

describe("change password", () => {
  const change = (access: string, currentPassword: string, newPassword: string) =>
    request(app).post("/api/v1/auth/change-password").set("Authorization", `Bearer ${access}`).send({ currentPassword, newPassword });

  it("requires authentication", async () => {
    expect((await request(app).post("/api/v1/auth/change-password").send({ currentPassword: OLD, newPassword: NEW })).status).toBe(401);
  });

  it("changes the password, ends other sessions and keeps this one signed in", async () => {
    const other = (await login(OLD)).body;
    const mine = (await login(OLD)).body;
    const res = await change(mine.accessToken, OLD, NEW);
    expect(res.status).toBe(200);
    expect(res.body.refreshToken).toBeTruthy();
    expect((await request(app).post("/api/v1/auth/refresh").send({ refreshToken: other.refreshToken })).status).toBe(401);
    expect((await request(app).post("/api/v1/auth/refresh").send({ refreshToken: res.body.refreshToken })).status).toBe(200);
    expect((await login(NEW)).status).toBe(200);
    expect((await login(OLD)).status).toBe(401);
  });

  it("rejects a wrong current password, an unchanged password and a weak one", async () => {
    const { accessToken } = (await login(OLD)).body;
    const wrong = await change(accessToken, "Not-My-Pass-1", NEW);
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details[0].field).toBe("currentPassword");
    const same = await change(accessToken, OLD, OLD);
    expect(same.status).toBe(400);
    expect(same.body.error.details[0].field).toBe("newPassword");
    expect((await change(accessToken, OLD, "short")).status).toBe(400);
    expect((await login(OLD)).status).toBe(200); // nothing changed
  });
});
