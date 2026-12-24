import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { userService } from "../src/modules/users/user.service";
import { makeUser, resetDb } from "./helpers";

const app = createApp();
beforeEach(resetDb);
afterAll(closeDb);

describe("profile", () => {
  it("updates only the allowed fields", async () => {
    const u = await makeUser("REQUESTER");
    const res = await request(app).patch("/api/v1/users/me").set(u.auth).send({ firstName: "Rita", phone: "9999999999", role: "ADMIN", email: "x@y.com" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ firstName: "Rita", phone: "9999999999", role: "REQUESTER" });
    expect(res.body.email).toBe(u.email);
  });

  it("rejects an empty update and a blank first name", async () => {
    const u = await makeUser();
    expect((await request(app).patch("/api/v1/users/me").set(u.auth).send({})).status).toBe(400);
    expect((await request(app).patch("/api/v1/users/me").set(u.auth).send({ firstName: " " })).status).toBe(400);
  });

  it("requires authentication", async () => {
    expect((await request(app).patch("/api/v1/users/me").send({ firstName: "A" })).status).toBe(401);
  });
});

describe("listing users", () => {
  it("is limited to admins and managers", async () => {
    for (const role of ["REQUESTER", "TECHNICIAN"] as const) {
      expect((await request(app).get("/api/v1/users").set((await makeUser(role)).auth)).status).toBe(403);
    }
    expect((await request(app).get("/api/v1/users").set((await makeUser("MANAGER")).auth)).status).toBe(200);
    expect((await request(app).get("/api/v1/users").set((await makeUser("ADMIN")).auth)).status).toBe(200);
  });

  it("paginates, filters and searches (case-insensitively)", async () => {
    const admin = await makeUser("ADMIN");
    for (let i = 0; i < 4; i++) await makeUser("TECHNICIAN");
    await makeUser("REQUESTER", { first_name: "Zelda" });

    const page1 = (await request(app).get("/api/v1/users?pageSize=3").set(admin.auth)).body;
    expect(page1).toMatchObject({ page: 1, pageSize: 3, total: 6 });
    expect(page1.items).toHaveLength(3);
    expect((await request(app).get("/api/v1/users?pageSize=3&page=2").set(admin.auth)).body.items).toHaveLength(3);

    expect((await request(app).get("/api/v1/users?role=TECHNICIAN").set(admin.auth)).body.total).toBe(4);
    expect((await request(app).get("/api/v1/users?search=zel").set(admin.auth)).body.items[0].firstName).toBe("Zelda");
    await db("users").where({ role: "TECHNICIAN" }).limit(1).update({ is_active: 0 });
    expect((await request(app).get("/api/v1/users?role=TECHNICIAN&isActive=true").set(admin.auth)).body.total).toBe(3);
  });

  it("validates the query and never exposes password hashes", async () => {
    const admin = await makeUser("ADMIN");
    expect((await request(app).get("/api/v1/users?pageSize=1000").set(admin.auth)).status).toBe(400);
    expect((await request(app).get("/api/v1/users?role=WIZARD").set(admin.auth)).status).toBe(400);
    expect(JSON.stringify((await request(app).get("/api/v1/users").set(admin.auth)).body)).not.toMatch(/hash|password/i);
  });
});

describe("admin user management", () => {
  const patch = (actor: { auth: Record<string, string> }, id: number, body: object) => request(app).patch(`/api/v1/users/${id}`).set(actor.auth).send(body);

  it("promotes a user to technician with a specialty", async () => {
    const admin = await makeUser("ADMIN");
    const target = await makeUser("REQUESTER");
    const res = await patch(admin, target.id, { role: "TECHNICIAN", specialty: "PLUMBING" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ role: "TECHNICIAN", specialty: "PLUMBING" });
  });

  it("clears the specialty when someone stops being a technician", async () => {
    const admin = await makeUser("ADMIN");
    const tech = await makeUser("TECHNICIAN", { specialty: "HVAC" });
    expect((await patch(admin, tech.id, { role: "MANAGER" })).body.specialty).toBeNull();
  });

  it("only admins may change users", async () => {
    const target = await makeUser();
    expect((await patch(await makeUser("MANAGER"), target.id, { role: "ADMIN" })).status).toBe(403);
    expect((await patch(await makeUser("REQUESTER"), target.id, { role: "ADMIN" })).status).toBe(403);
  });

  it("validates the input and reports a missing user", async () => {
    const admin = await makeUser("ADMIN");
    const target = await makeUser();
    expect((await patch(admin, target.id, { role: "GOD" })).status).toBe(400);
    expect((await patch(admin, target.id, {})).status).toBe(400);
    expect((await patch(admin, 99999, { role: "MANAGER" })).status).toBe(404);
    expect((await request(app).patch("/api/v1/users/abc").set(admin.auth).send({ role: "MANAGER" })).status).toBe(400);
  });

  it("will not let an admin remove their own access", async () => {
    const admin = await makeUser("ADMIN");
    await makeUser("ADMIN"); // another admin exists, so it is the self-lockout rule being tested
    expect((await patch(admin, admin.id, { role: "MANAGER" })).status).toBe(409);
    expect((await patch(admin, admin.id, { isActive: false })).status).toBe(409);
  });

  it("keeps at least one active administrator (defence in depth, tested at the service level)", async () => {
    // Through the API this guard cannot fire: the caller must be an active admin and may not demote themselves, so two
    // active admins always exist. The service still enforces it so a future code path cannot bypass it.
    const onlyAdmin = await makeUser("ADMIN");
    await makeUser("ADMIN", { is_active: 0 }); // inactive admins must not count
    const outsider = { id: 999999, email: "x@example.com", role: "ADMIN", firstName: "X", lastName: "Y" } as const;

    await expect(userService.adminUpdate(outsider, onlyAdmin.id, { role: "MANAGER" })).rejects.toMatchObject({ status: 409 });
    await expect(userService.adminUpdate(outsider, onlyAdmin.id, { isActive: false })).rejects.toMatchObject({ status: 409 });
    expect((await db("users").where({ id: onlyAdmin.id }).first()).role).toBe("ADMIN");

    await makeUser("ADMIN"); // a second ACTIVE admin makes the change legitimate
    await expect(userService.adminUpdate(outsider, onlyAdmin.id, { role: "MANAGER" })).resolves.toMatchObject({ role: "MANAGER" });
  });

  it("deactivation ends the user's sessions and blocks their token", async () => {
    const admin = await makeUser("ADMIN");
    const target = await makeUser();
    await db("refresh_tokens").insert({ user_id: target.id, token_hash: "d".repeat(64), expires_at: new Date(Date.now() + 100000) });
    expect((await patch(admin, target.id, { isActive: false })).status).toBe(200);
    expect((await db("refresh_tokens").where({ user_id: target.id }).first()).revoked_at).not.toBeNull();
    expect((await request(app).get("/api/v1/auth/me").set(target.auth)).status).toBe(401);
  });
});
