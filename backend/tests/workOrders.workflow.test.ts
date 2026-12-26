import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { makeBuilding, makeUser, makeWorkOrder, resetDb } from "./helpers";

const app = createApp();
beforeEach(resetDb);
afterAll(closeDb);

const H = 3600_000;
type Auth = { auth: Record<string, string>; id: number };

async function setup(over: Record<string, unknown> = {}) {
  const requester = await makeUser("REQUESTER");
  const tech = await makeUser("TECHNICIAN", { specialty: "PLUMBING" });
  const manager = await makeUser("MANAGER");
  const building = await makeBuilding();
  const id = await makeWorkOrder(requester.id, building, over);
  return { requester, tech, manager, building, id };
}

const call = (verb: "post" | "put", a: Auth, path: string, body: object = {}) => request(app)[verb](`/api/v1/work-orders${path}`).set(a.auth).send(body);
const assign = (a: Auth, id: number, assigneeId: number) => call("post", a, `/${id}/assign`, { assigneeId });
const move = (a: Auth, id: number, to: string, note?: string) => call("post", a, `/${id}/transition`, { to, note });
const row = (id: number) => db("work_orders").where({ id }).first();

describe("assignment", () => {
  it("assigns a technician, marks the response SLA as met and records the event", async () => {
    const s = await setup();
    const res = await assign(s.manager, s.id, s.tech.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "ASSIGNED", assignee: { id: s.tech.id } });
    expect(res.body.respondedAt).not.toBeNull();
    expect(res.body.sla.response).toBe("MET");
    expect(res.body.events.at(-1)).toMatchObject({ type: "ASSIGNED", fromStatus: "SUBMITTED", toStatus: "ASSIGNED" });
  });

  it("is for managers and admins only", async () => {
    const s = await setup();
    expect((await assign(s.tech, s.id, s.tech.id)).status).toBe(403);
    expect((await assign(s.requester, s.id, s.tech.id)).status).toBe(403); // they can see their own ticket, but assigning is not theirs to do
  });

  it("only accepts an active technician as the assignee", async () => {
    const s = await setup();
    const other = await makeUser("REQUESTER");
    const inactive = await makeUser("TECHNICIAN", { is_active: 0 });
    for (const bad of [other.id, inactive.id, 99999]) {
      const res = await assign(s.manager, s.id, bad);
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].field).toBe("assigneeId");
    }
  });

  it("reassigns, sending the ticket back to ASSIGNED, and keeps the original response time", async () => {
    const s = await setup();
    const tech2 = await makeUser("TECHNICIAN");
    await assign(s.manager, s.id, s.tech.id);
    const firstResponse = (await row(s.id)).responded_at;
    await move(s.tech, s.id, "IN_PROGRESS");
    const res = await assign(s.manager, s.id, tech2.id);
    expect(res.body).toMatchObject({ status: "ASSIGNED", assignee: { id: tech2.id } });
    expect(res.body.events.at(-1).message).toMatch(/^Reassigned/);
    expect((await row(s.id)).responded_at.getTime()).toBe(firstResponse.getTime());
  });

  it("rejects assigning to the same technician again, and assigning finished or held tickets", async () => {
    const s = await setup();
    await assign(s.manager, s.id, s.tech.id);
    expect((await assign(s.manager, s.id, s.tech.id)).status).toBe(409);
    for (const status of ["ON_HOLD", "RESOLVED", "CLOSED", "CANCELLED"]) {
      const t = await makeWorkOrder(s.requester.id, s.building, { status });
      expect((await assign(s.manager, t, s.tech.id)).status).toBe(409);
    }
  });
});

describe("the workflow over HTTP", () => {
  it("takes a ticket from creation to closed, with a complete timeline", async () => {
    const s = await setup();
    await assign(s.manager, s.id, s.tech.id);
    expect((await move(s.tech, s.id, "IN_PROGRESS")).body.status).toBe("IN_PROGRESS");
    expect((await move(s.tech, s.id, "ON_HOLD", "waiting for a washer")).body.status).toBe("ON_HOLD");
    expect((await move(s.tech, s.id, "IN_PROGRESS")).body.status).toBe("IN_PROGRESS");
    const resolved = await move(s.tech, s.id, "RESOLVED", "Replaced the washer; no more drip.");
    expect(resolved.body).toMatchObject({ status: "RESOLVED", resolutionNotes: "Replaced the washer; no more drip." });
    expect(resolved.body.resolvedAt).not.toBeNull();
    const closed = await move(s.requester, s.id, "CLOSED");
    expect(closed.body.status).toBe("CLOSED");
    expect(closed.body.closedAt).not.toBeNull();
    const types = closed.body.events.map((e: { type: string }) => e.type);
    expect(types).toEqual(["ASSIGNED", "STATUS_CHANGED", "STATUS_CHANGED", "STATUS_CHANGED", "STATUS_CHANGED", "STATUS_CHANGED"]);
  });

  it("answers with the right status code for each kind of refusal", async () => {
    const s = await setup();
    const stranger = await makeUser("TECHNICIAN");
    expect((await move(s.manager, s.id, "RESOLVED", "x")).status).toBe(409); // impossible move
    await assign(s.manager, s.id, s.tech.id);
    expect((await move(s.requester, s.id, "IN_PROGRESS")).status).toBe(403); // visible, but not theirs to do
    expect((await move(stranger, s.id, "IN_PROGRESS")).status).toBe(404); // cannot even see it
    await move(s.tech, s.id, "IN_PROGRESS");
    const noNote = await move(s.tech, s.id, "ON_HOLD");
    expect(noNote.status).toBe(400);
    expect(noNote.body.error.details[0].field).toBe("note");
    expect((await call("post", s.tech, `/${s.id}/transition`, { to: "FLYING" })).status).toBe(400);
  });

  it("lets the requester cancel their own unassigned ticket but not one that is assigned", async () => {
    const s = await setup();
    const own = await move(s.requester, s.id, "CANCELLED", "fixed it myself");
    expect(own.body.status).toBe("CANCELLED");
    expect(own.body.closedAt).not.toBeNull();
    const t2 = await makeWorkOrder(s.requester.id, s.building, { status: "ASSIGNED", assignee_id: s.tech.id });
    expect((await move(s.requester, t2, "CANCELLED", "no")).status).toBe(403);
    expect((await move(s.manager, t2, "CANCELLED", "duplicate of another ticket")).status).toBe(200);
  });

  it("reopens a resolved ticket, counting reopens and keeping the original deadline", async () => {
    const s = await setup({ status: "RESOLVED", assignee_id: undefined });
    await db("work_orders").where({ id: s.id }).update({ assignee_id: s.tech.id, resolved_at: new Date(), resolution_notes: "done" });
    const dueBefore = (await row(s.id)).resolution_due_at.getTime();
    const res = await move(s.requester, s.id, "IN_PROGRESS", "It is leaking again");
    expect(res.body).toMatchObject({ status: "IN_PROGRESS", reopenCount: 1, resolvedAt: null });
    expect(res.body.events.at(-1)).toMatchObject({ type: "REOPENED", message: "Reopened: It is leaking again" });
    expect((await row(s.id)).resolution_due_at.getTime()).toBe(dueBefore);
  });

  it("two people acting at once are handled one after the other", async () => {
    const s = await setup({ status: "IN_PROGRESS" });
    await db("work_orders").where({ id: s.id }).update({ assignee_id: s.tech.id });
    const [a, b] = await Promise.all([move(s.tech, s.id, "RESOLVED", "fixed"), move(s.manager, s.id, "CANCELLED", "no longer needed")]);
    expect([a.status, b.status].sort()).toEqual([200, 409]); // exactly one wins; the loser sees the new state and is refused
    expect(["RESOLVED", "CANCELLED"]).toContain((await row(s.id)).status);
    expect(await db("work_order_events").where({ work_order_id: s.id }).count({ n: "*" }).first()).toMatchObject({ n: 1 });
  });
});

describe("pausing the SLA clock while on hold", () => {
  it("moves both deadlines later by the time spent on hold", async () => {
    const s = await setup({ status: "ON_HOLD" });
    const heldFor = 3 * H;
    const before = await row(s.id);
    await db("work_orders").where({ id: s.id }).update({ assignee_id: s.tech.id, on_hold_since: new Date(Date.now() - heldFor), responded_at: new Date() });
    const res = await move(s.tech, s.id, "IN_PROGRESS");
    expect(res.status).toBe(200);
    const after = await row(s.id);
    const shift = after.resolution_due_at.getTime() - before.resolution_due_at.getTime();
    expect(shift).toBeGreaterThanOrEqual(heldFor);
    expect(shift).toBeLessThan(heldFor + 10_000);
    expect(after.on_hold_since).toBeNull();
    expect(Number(after.paused_ms_total)).toBe(shift);
    expect(res.body.events.at(-1).message).toMatch(/resumed after 180 minute/);
  });

  it("accumulates across several holds", async () => {
    const s = await setup({ status: "ON_HOLD", paused_ms_total: 2 * H });
    await db("work_orders").where({ id: s.id }).update({ assignee_id: s.tech.id, on_hold_since: new Date(Date.now() - H) });
    await move(s.tech, s.id, "IN_PROGRESS");
    const total = Number((await row(s.id)).paused_ms_total);
    expect(total).toBeGreaterThanOrEqual(3 * H);
    expect(total).toBeLessThan(3 * H + 10_000);
  });

  it("starts the pause when the ticket goes on hold", async () => {
    const s = await setup({ status: "IN_PROGRESS" });
    await db("work_orders").where({ id: s.id }).update({ assignee_id: s.tech.id });
    const res = await move(s.tech, s.id, "ON_HOLD", "waiting");
    expect(res.body.onHoldSince).not.toBeNull();
    expect(res.body.sla).toMatchObject({ resolution: "PAUSED", minutesToResolutionDue: null });
  });
});

describe("comments", () => {
  it("lets anyone who can see the ticket comment, and shows it in the timeline", async () => {
    const s = await setup({ status: "IN_PROGRESS" });
    await db("work_orders").where({ id: s.id }).update({ assignee_id: s.tech.id });
    const a = await call("post", s.requester, `/${s.id}/comments`, { message: "It is getting worse." });
    expect(a.status).toBe(201);
    const b = await call("post", s.tech, `/${s.id}/comments`, { message: "On my way." });
    expect(b.body.events.slice(-2).map((e: { message: string; type: string }) => [e.type, e.message])).toEqual([["COMMENT", "It is getting worse."], ["COMMENT", "On my way."]]);
  });

  it("hides the ticket from strangers, rejects empty comments, and stops after closing", async () => {
    const s = await setup();
    const stranger = await makeUser("REQUESTER");
    expect((await call("post", stranger, `/${s.id}/comments`, { message: "hi" })).status).toBe(404);
    expect((await call("post", s.requester, `/${s.id}/comments`, { message: "  " })).status).toBe(400);
    for (const status of ["CLOSED", "CANCELLED"]) {
      const t = await makeWorkOrder(s.requester.id, s.building, { status });
      expect((await call("post", s.requester, `/${t}/comments`, { message: "late" })).status).toBe(409);
    }
    const resolved = await makeWorkOrder(s.requester.id, s.building, { status: "RESOLVED" });
    expect((await call("post", s.requester, `/${resolved}/comments`, { message: "thanks!" })).status).toBe(201);
  });
});

describe("changing priority", () => {
  it("recomputes deadlines from the creation time with the new targets", async () => {
    const s = await setup({ created_at: new Date(Date.now() - H) });
    const res = await call("put", s.manager, `/${s.id}/priority`, { priority: "CRITICAL" });
    expect(res.status).toBe(200);
    const created = new Date(res.body.createdAt).getTime();
    expect(new Date(res.body.resolutionDueAt).getTime() - created).toBe(4 * H); // CRITICAL: 4 hours from creation
    expect(new Date(res.body.responseDueAt).getTime() - created).toBe(30 * 60_000);
    expect(res.body.events.at(-1)).toMatchObject({ type: "PRIORITY_CHANGED" });
  });

  it("keeps time already spent on hold when recomputing", async () => {
    const s = await setup({ paused_ms_total: 2 * H });
    const res = await call("put", s.manager, `/${s.id}/priority`, { priority: "HIGH" });
    const created = new Date(res.body.createdAt).getTime();
    expect(new Date(res.body.resolutionDueAt).getTime() - created).toBe(24 * H + 2 * H);
  });

  it("does not touch a response deadline that has already been met", async () => {
    const s = await setup({ responded_at: new Date(), status: "ASSIGNED" });
    const before = (await row(s.id)).response_due_at.getTime();
    await call("put", s.manager, `/${s.id}/priority`, { priority: "CRITICAL" });
    expect((await row(s.id)).response_due_at.getTime()).toBe(before);
  });

  it("is for managers, only for open tickets, and rejects no-op changes", async () => {
    const s = await setup();
    expect((await call("put", s.tech, `/${s.id}/priority`, { priority: "HIGH" })).status).toBe(403);
    expect((await call("put", s.requester, `/${s.id}/priority`, { priority: "HIGH" })).status).toBe(403);
    expect((await call("put", s.manager, `/${s.id}/priority`, { priority: "MEDIUM" })).status).toBe(409); // already MEDIUM
    expect((await call("put", s.manager, `/${s.id}/priority`, { priority: "URGENT" })).status).toBe(400);
    const done = await makeWorkOrder(s.requester.id, s.building, { status: "CLOSED" });
    expect((await call("put", s.manager, `/${done}/priority`, { priority: "HIGH" })).status).toBe(409);
  });
});
