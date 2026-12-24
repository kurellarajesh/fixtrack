import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { slaService } from "../src/modules/sla/sla.service";
import { makeUser, resetDb } from "./helpers";

const app = createApp();
beforeEach(resetDb);
afterAll(closeDb);

describe("SLA policies", () => {
  it("ships with defaults for every priority, most urgent first", async () => {
    const res = await request(app).get("/api/v1/sla-policies").set((await makeUser("REQUESTER")).auth);
    expect(res.status).toBe(200);
    expect(res.body.map((p: { priority: string }) => p.priority)).toEqual(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);
    expect(res.body[0]).toMatchObject({ priority: "CRITICAL", responseMinutes: 30, resolutionMinutes: 240 });
  });

  it("lets an admin change one priority", async () => {
    const admin = await makeUser("ADMIN");
    const res = await request(app).put("/api/v1/sla-policies/HIGH").set(admin.auth).send({ responseMinutes: 60, resolutionMinutes: 12 * 60 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ priority: "HIGH", responseMinutes: 60, resolutionMinutes: 720 });
    expect(await slaService.targetsFor("HIGH")).toEqual({ responseMinutes: 60, resolutionMinutes: 720 });
  });

  it("is admin-only to change", async () => {
    for (const role of ["MANAGER", "TECHNICIAN", "REQUESTER"] as const) {
      const res = await request(app).put("/api/v1/sla-policies/LOW").set((await makeUser(role)).auth).send({ responseMinutes: 60, resolutionMinutes: 600 });
      expect(res.status).toBe(403);
    }
  });

  it("validates the numbers", async () => {
    const admin = await makeUser("ADMIN");
    const put = (body: object, p = "LOW") => request(app).put(`/api/v1/sla-policies/${p}`).set(admin.auth).send(body);
    expect((await put({ responseMinutes: 0, resolutionMinutes: 100 })).status).toBe(400);
    expect((await put({ responseMinutes: 100, resolutionMinutes: 100 })).status).toBe(400); // resolution must be longer
    expect((await put({ responseMinutes: 1.5, resolutionMinutes: 100 })).status).toBe(400);
    expect((await put({ responseMinutes: 10, resolutionMinutes: 99999999 })).status).toBe(400);
    expect((await put({ responseMinutes: 10, resolutionMinutes: 100 }, "URGENT")).status).toBe(400);
  });

  it("keeps urgent priorities at least as fast as calmer ones", async () => {
    const admin = await makeUser("ADMIN");
    // LOW is 24h / 7d by default. Making MEDIUM slower than LOW would invert the order.
    const tooSlow = await request(app).put("/api/v1/sla-policies/MEDIUM").set(admin.auth).send({ responseMinutes: 30 * 60, resolutionMinutes: 30 * 24 * 60 });
    expect(tooSlow.status).toBe(400);
    expect(tooSlow.body.error.message).toMatch(/MEDIUM cannot have longer targets than LOW/);
    // Making CRITICAL faster is always fine.
    expect((await request(app).put("/api/v1/sla-policies/CRITICAL").set(admin.auth).send({ responseMinutes: 10, resolutionMinutes: 60 })).status).toBe(200);
  });

  it("is enforced by the database too (resolution must exceed response)", async () => {
    await expect(db("sla_policies").where({ priority: "LOW" }).update({ response_minutes: 500, resolution_minutes: 100 })).rejects.toThrow();
  });
});
