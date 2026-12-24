import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { makeUser, resetDb } from "./helpers";

const app = createApp();
beforeEach(resetDb);
afterAll(closeDb);

describe("buildings", () => {
  it("lets an admin create one and everyone signed in read the active ones", async () => {
    const admin = await makeUser("ADMIN");
    const created = await request(app).post("/api/v1/buildings").set(admin.auth).send({ name: "  Block A ", address: "1 Main Rd" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: "Block A", address: "1 Main Rd", isActive: true });
    const list = await request(app).get("/api/v1/buildings").set((await makeUser("REQUESTER")).auth);
    expect(list.body).toHaveLength(1);
  });

  it("only admins may create or change buildings", async () => {
    for (const role of ["MANAGER", "TECHNICIAN", "REQUESTER"] as const) {
      const u = await makeUser(role);
      expect((await request(app).post("/api/v1/buildings").set(u.auth).send({ name: "X" })).status).toBe(403);
    }
    expect((await request(app).post("/api/v1/buildings").send({ name: "X" })).status).toBe(401);
  });

  it("validates input and rejects duplicate names", async () => {
    const admin = await makeUser("ADMIN");
    expect((await request(app).post("/api/v1/buildings").set(admin.auth).send({ name: " " })).status).toBe(400);
    await request(app).post("/api/v1/buildings").set(admin.auth).send({ name: "Block A" });
    expect((await request(app).post("/api/v1/buildings").set(admin.auth).send({ name: "Block A" })).status).toBe(409);
  });

  it("deactivates instead of deleting, hiding inactive ones from most people", async () => {
    const admin = await makeUser("ADMIN");
    const manager = await makeUser("MANAGER");
    const requester = await makeUser("REQUESTER");
    const id = (await request(app).post("/api/v1/buildings").set(admin.auth).send({ name: "Old Wing" })).body.id;
    await request(app).post("/api/v1/buildings").set(admin.auth).send({ name: "New Wing" });

    expect((await request(app).patch(`/api/v1/buildings/${id}`).set(admin.auth).send({ isActive: false })).body.isActive).toBe(false);
    expect((await request(app).get("/api/v1/buildings").set(requester.auth)).body.map((b: { name: string }) => b.name)).toEqual(["New Wing"]);
    // A requester asking for inactive ones still only gets the active ones.
    expect((await request(app).get("/api/v1/buildings?includeInactive=true").set(requester.auth)).body).toHaveLength(1);
    expect((await request(app).get("/api/v1/buildings?includeInactive=true").set(manager.auth)).body).toHaveLength(2);
    expect(await db("buildings").count({ n: "*" }).first()).toMatchObject({ n: 2 }); // still in the database
  });

  it("edits, and handles missing ids and renaming to an existing name", async () => {
    const admin = await makeUser("ADMIN");
    const a = (await request(app).post("/api/v1/buildings").set(admin.auth).send({ name: "A" })).body.id;
    await request(app).post("/api/v1/buildings").set(admin.auth).send({ name: "B" });
    expect((await request(app).patch(`/api/v1/buildings/${a}`).set(admin.auth).send({ address: "New road" })).body.address).toBe("New road");
    expect((await request(app).patch(`/api/v1/buildings/${a}`).set(admin.auth).send({ name: "B" })).status).toBe(409);
    expect((await request(app).patch("/api/v1/buildings/9999").set(admin.auth).send({ name: "Z" })).status).toBe(404);
    expect((await request(app).patch(`/api/v1/buildings/${a}`).set(admin.auth).send({})).status).toBe(400);
  });
});
