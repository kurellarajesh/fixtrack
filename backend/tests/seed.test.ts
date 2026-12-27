import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { DEMO_PASSWORD, seedDemo } from "../src/db/seed";
import { resetDb } from "./helpers";

const app = createApp();
beforeEach(resetDb);
afterAll(closeDb);

describe("demo seed", () => {
  it("creates users, buildings and tickets in every workflow state", async () => {
    expect(await seedDemo()).toBe(true);
    expect(await db("users").count({ n: "*" }).first()).toMatchObject({ n: 7 });
    expect(await db("buildings").count({ n: "*" }).first()).toMatchObject({ n: 3 });
    const byTitle = Object.fromEntries((await db("work_orders")).map((t) => [t.title, t]));
    expect(byTitle["Flickering lights in the lobby"].status).toBe("SUBMITTED");
    expect(byTitle["Tap running in the 3rd floor kitchenette"].status).toBe("ASSIGNED");
    expect(byTitle["Socket sparks when used"].status).toBe("ON_HOLD");
    expect(byTitle["Blocked basin in the 2nd floor restroom"].status).toBe("RESOLVED");
    expect(byTitle["Loose shelf in storage bay 4"].status).toBe("CLOSED");
    expect(byTitle["Paint touch-up in reception"].status).toBe("CANCELLED");
  });

  it("includes tickets the real SLA sweep escalated", async () => {
    await seedDemo();
    const byTitle = Object.fromEntries((await db("work_orders")).map((t) => [t.title, t]));
    expect(byTitle["Door to server room will not lock"].escalation_level).toBe(1); // unassigned for 12h, MEDIUM response is 8h
    expect(byTitle["Cold store temperature rising"].escalation_level).toBe(2); // HIGH resolution is 24h, open for 30h
    expect(byTitle["Socket sparks when used"].escalation_level).toBe(0); // on hold: the clock is paused
    expect(await db("notifications").where({ type: "ESCALATION" }).count({ n: "*" }).first()).not.toMatchObject({ n: 0 });
  });

  it("is idempotent", async () => {
    await seedDemo();
    expect(await seedDemo()).toBe(false);
    expect(await db("users").count({ n: "*" }).first()).toMatchObject({ n: 7 });
    expect(await db("work_orders").count({ n: "*" }).first()).toMatchObject({ n: 8 });
  });

  it("produces data that behaves correctly through the API for each role", async () => {
    await seedDemo();
    const login = async (email: string) => (await request(app).post("/api/v1/auth/login").send({ email, password: DEMO_PASSWORD })).body.accessToken as string;
    const list = async (email: string) => (await request(app).get("/api/v1/work-orders").set("Authorization", `Bearer ${await login(email)}`)).body.total as number;
    expect(await list("manager@demo.local")).toBe(8);
    expect(await list("priya@demo.local")).toBe(4); // lobby lights, kitchenette tap, socket and loose shelf
    expect(await list("plumber@demo.local")).toBeGreaterThanOrEqual(3);
    const dash = (await request(app).get("/api/v1/dashboard").set("Authorization", `Bearer ${await login("manager@demo.local")}`)).body;
    expect(dash.totals.escalated).toBe(2);
    expect(dash.totals.overdue).toBeGreaterThanOrEqual(1);
  });
});
