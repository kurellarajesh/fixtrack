import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { makeBuilding, makeUser, resetDb } from "./helpers";

const app = createApp();
beforeEach(resetDb);
afterAll(closeDb);

const body = (buildingId: number, over: object = {}) => ({
  title: "Broken light in corridor",
  description: "The corridor light on level 2 flickers and then goes out.",
  buildingId,
  locationDetail: "Level 2, east corridor",
  category: "ELECTRICAL",
  ...over,
});
const create = (auth: Record<string, string>, payload: object) => request(app).post("/api/v1/work-orders").set(auth).send(payload);

describe("creating a work order", () => {
  it("creates a SUBMITTED ticket with a ticket number, MEDIUM priority and SLA deadlines", async () => {
    const requester = await makeUser("REQUESTER");
    const b = await makeBuilding();
    const before = Date.now();
    const res = await create(requester.auth, body(b));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      title: "Broken light in corridor", status: "SUBMITTED", priority: "MEDIUM", category: "ELECTRICAL",
      locationDetail: "Level 2, east corridor", assignee: null, escalationLevel: 0, reopenCount: 0,
    });
    expect(res.body.ticketNumber).toMatch(/^WO-\d{4}-\d{5}$/);
    expect(res.body.ticketNumber.endsWith(String(res.body.id).padStart(5, "0"))).toBe(true);
    expect(res.body.requester.id).toBe(requester.id);

    // MEDIUM defaults: respond within 8 hours, resolve within 3 days.
    const created = new Date(res.body.createdAt).getTime();
    expect(created).toBeGreaterThanOrEqual(before - 1);
    expect(new Date(res.body.responseDueAt).getTime() - created).toBe(8 * 3600_000);
    expect(new Date(res.body.resolutionDueAt).getTime() - created).toBe(72 * 3600_000);
    expect(res.body.sla).toMatchObject({ response: "ON_TRACK", resolution: "ON_TRACK", overdue: false });
  });

  it("writes a CREATED event to the timeline", async () => {
    const requester = await makeUser("REQUESTER");
    const res = await create(requester.auth, body(await makeBuilding()));
    expect(res.body.events).toHaveLength(1);
    expect(res.body.events[0]).toMatchObject({ type: "CREATED", toStatus: "SUBMITTED", message: "Ticket created." });
    expect(res.body.events[0].actor.id).toBe(requester.id);
  });

  it("lets a manager set the priority, which sets tighter deadlines", async () => {
    const manager = await makeUser("MANAGER");
    const res = await create(manager.auth, body(await makeBuilding(), { priority: "CRITICAL" }));
    expect(res.status).toBe(201);
    const created = new Date(res.body.createdAt).getTime();
    expect(new Date(res.body.responseDueAt).getTime() - created).toBe(30 * 60_000);
    expect(new Date(res.body.resolutionDueAt).getTime() - created).toBe(4 * 3600_000);
  });

  it("uses the admin-edited SLA policy", async () => {
    await db("sla_policies").where({ priority: "MEDIUM" }).update({ response_minutes: 60, resolution_minutes: 600 });
    const res = await create((await makeUser("REQUESTER")).auth, body(await makeBuilding()));
    const created = new Date(res.body.createdAt).getTime();
    expect(new Date(res.body.responseDueAt).getTime() - created).toBe(60 * 60_000);
    expect(new Date(res.body.resolutionDueAt).getTime() - created).toBe(600 * 60_000);
  });

  it("does not let a requester or technician choose a higher priority", async () => {
    const b = await makeBuilding();
    for (const role of ["REQUESTER", "TECHNICIAN"] as const) {
      const res = await create((await makeUser(role)).auth, body(b, { priority: "CRITICAL" }));
      expect(res.status).toBe(403);
    }
    // Explicitly asking for the default is harmless.
    expect((await create((await makeUser("REQUESTER")).auth, body(b, { priority: "MEDIUM" }))).status).toBe(201);
    expect(await db("work_orders").count({ n: "*" }).first()).toMatchObject({ n: 1 });
  });

  it("any signed-in role can report a problem, but anonymous callers cannot", async () => {
    const b = await makeBuilding();
    for (const role of ["REQUESTER", "TECHNICIAN", "MANAGER", "ADMIN"] as const) {
      expect((await create((await makeUser(role)).auth, body(b))).status).toBe(201);
    }
    expect((await request(app).post("/api/v1/work-orders").send(body(b))).status).toBe(401);
  });

  it("rejects an unknown or deactivated building", async () => {
    const requester = await makeUser("REQUESTER");
    const unknown = await create(requester.auth, body(99999));
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.details[0].field).toBe("buildingId");
    expect((await create(requester.auth, body(await makeBuilding("Closed", false)))).status).toBe(400);
  });

  it("validates the other fields", async () => {
    const requester = await makeUser("REQUESTER");
    const b = await makeBuilding();
    const res = await create(requester.auth, body(b, { title: "ab", description: "", category: "MAGIC" }));
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(["category", "description", "title"]);
    expect((await create(requester.auth, body(b, { buildingId: "1" }))).status).toBe(400); // must be a number
  });

  it("gives every ticket a unique number, even when created at the same moment", async () => {
    const requester = await makeUser("REQUESTER");
    const b = await makeBuilding();
    const results = await Promise.all(Array.from({ length: 6 }, () => create(requester.auth, body(b))));
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => r.body.ticketNumber)).size).toBe(6);
  });
});
