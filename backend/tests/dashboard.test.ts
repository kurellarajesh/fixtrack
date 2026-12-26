import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb } from "../src/db/knex";
import { makeBuilding, makeUser, makeWorkOrder, resetDb } from "./helpers";

const app = createApp();
beforeEach(resetDb);
afterAll(closeDb);

const H = 3600_000;
const D = 24 * H;
const dash = (a: { auth: Record<string, string> }) => request(app).get("/api/v1/dashboard").set(a.auth);

async function scene() {
  const alice = await makeUser("REQUESTER");
  const bob = await makeUser("REQUESTER");
  const tech = await makeUser("TECHNICIAN", { specialty: "HVAC" });
  const manager = await makeUser("MANAGER");
  const b1 = await makeBuilding("Tower");
  const b2 = await makeBuilding("Annex");
  const now = Date.now();
  const t = (requester: number, building: number, over: Record<string, unknown>) => makeWorkOrder(requester, building, over);

  await t(alice.id, b1, { status: "SUBMITTED", priority: "HIGH" });
  await t(alice.id, b1, { status: "ASSIGNED", assignee_id: tech.id, priority: "LOW" });
  await t(bob.id, b2, { status: "IN_PROGRESS", assignee_id: tech.id, priority: "CRITICAL", resolution_due_at: new Date(now - 2 * H), escalation_level: 2 }); // overdue + escalated
  await t(bob.id, b2, { status: "ON_HOLD", assignee_id: tech.id, priority: "MEDIUM", resolution_due_at: new Date(now - 5 * H) }); // paused: never overdue
  await t(alice.id, b1, { status: "RESOLVED", assignee_id: tech.id, resolved_at: new Date(now - 1 * D), created_at: new Date(now - 1 * D - 4 * H), resolution_due_at: new Date(now + D) }); // met, 4h to resolve
  await t(bob.id, b2, { status: "CLOSED", assignee_id: tech.id, resolved_at: new Date(now - 2 * D), created_at: new Date(now - 2 * D - 10 * H), resolution_due_at: new Date(now - 2 * D - 5 * H) }); // missed, 10h
  await t(bob.id, b2, { status: "CLOSED", resolved_at: new Date(now - 60 * D), created_at: new Date(now - 61 * D) }); // too old for the 30-day window
  await t(bob.id, b2, { status: "CANCELLED" });
  return { alice, bob, tech, manager };
}

describe("manager dashboard", () => {
  it("summarises the whole facility", async () => {
    const s = await scene();
    const body = (await dash(s.manager)).body;
    expect(body.scope).toBe("ALL");
    expect(body.byStatus).toEqual({ SUBMITTED: 1, ASSIGNED: 1, IN_PROGRESS: 1, ON_HOLD: 1, RESOLVED: 1, CLOSED: 2, CANCELLED: 1 });
    expect(body.totals).toEqual({ open: 4, unassigned: 1, overdue: 1, escalated: 1, awaitingConfirmation: 1 });
    expect(body.byPriority).toEqual({ LOW: 1, MEDIUM: 1, HIGH: 1, CRITICAL: 1 }); // open tickets only
  });

  it("computes SLA compliance and average time to resolve over the last 30 days", async () => {
    const s = await scene();
    const { sla } = (await dash(s.manager)).body;
    expect(sla.resolvedLast30Days).toBe(2); // the 60-day-old ticket is excluded
    expect(sla.compliancePercent).toBe(50); // one met, one missed
    expect(sla.avgResolutionHours).toBe(7); // (4h + 10h) / 2
  });

  it("reports no compliance figure, rather than 0%, when nothing has been finished", async () => {
    const m = await makeUser("MANAGER");
    const body = (await dash(m)).body;
    expect(body.sla).toEqual({ resolvedLast30Days: 0, compliancePercent: null, avgResolutionHours: null });
  });

  it("counts tickets created per day for the last seven days, with zeros for quiet days", async () => {
    const s = await scene();
    const days = (await dash(s.manager)).body.createdPerDay;
    expect(days).toHaveLength(7);
    expect(days.at(-1).date).toBe(new Date().toISOString().slice(0, 10)); // today is last
    expect(days.reduce((n: number, d: { count: number }) => n + d.count, 0)).toBe(7); // 8 tickets minus the 61-day-old one
    expect(days.some((d: { count: number }) => d.count === 0)).toBe(true);
  });

  it("lists the busiest buildings and the technicians' workload", async () => {
    const s = await scene();
    const body = (await dash(s.manager)).body;
    expect(body.topBuildings).toEqual([{ name: expect.stringMatching(/^Annex/), openTickets: 2 }, { name: expect.stringMatching(/^Tower/), openTickets: 2 }]);
    expect(body.technicianWorkload[0]).toMatchObject({ technician: { id: s.tech.id }, openTickets: 3, workload: 1 + 4 + 2 });
  });
});

describe("scoping by role", () => {
  it("a requester sees only their own tickets and no facility-wide breakdowns", async () => {
    const s = await scene();
    const body = (await dash(s.alice)).body;
    expect(body.scope).toBe("MINE");
    expect(body.byStatus).toMatchObject({ SUBMITTED: 1, ASSIGNED: 1, RESOLVED: 1, IN_PROGRESS: 0, CLOSED: 0 });
    expect(body.totals).toMatchObject({ open: 2, awaitingConfirmation: 1, overdue: 0 });
    expect(body.topBuildings).toEqual([]);
    expect(body.technicianWorkload).toEqual([]);
  });

  it("a technician sees their assigned work", async () => {
    const s = await scene();
    const body = (await dash(s.tech)).body;
    expect(body.scope).toBe("MINE");
    expect(body.totals).toMatchObject({ open: 3, overdue: 1, escalated: 1 });
    expect(body.sla.resolvedLast30Days).toBe(2);
    expect(body.technicianWorkload).toEqual([]);
  });

  it("someone with no tickets gets zeros, not errors", async () => {
    const nobody = await makeUser("REQUESTER");
    const body = (await dash(nobody)).body;
    expect(body.totals).toEqual({ open: 0, unassigned: 0, overdue: 0, escalated: 0, awaitingConfirmation: 0 });
    expect(Object.values(body.byStatus).every((n) => n === 0)).toBe(true);
  });

  it("requires authentication", async () => {
    expect((await request(app).get("/api/v1/dashboard")).status).toBe(401);
  });
});
