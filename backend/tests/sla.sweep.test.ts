import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { startSlaScheduler } from "../src/modules/sla/sla.scheduler";
import { AUTO_CLOSE_AFTER_MS, runSlaSweep } from "../src/modules/sla/sla.sweep";
import { outbox } from "../src/utils/mailer";
import { makeBuilding, makeUser, makeWorkOrder, resetDb } from "./helpers";

const H = 3600_000;
const app = createApp();

beforeEach(async () => {
  await resetDb();
  outbox.length = 0;
});
afterAll(closeDb);

async function scene() {
  const requester = await makeUser("REQUESTER");
  const tech = await makeUser("TECHNICIAN");
  const manager = await makeUser("MANAGER");
  const admin = await makeUser("ADMIN");
  const building = await makeBuilding();
  const now = new Date("2026-06-10T12:00:00.000Z");
  const ticket = (over: Record<string, unknown> = {}) =>
    makeWorkOrder(requester.id, building, { title: "Lift stuck", ticket_number: `WO-${Math.random().toString(36).slice(2, 8)}`, created_at: new Date(now.getTime() - 100 * H), ...over });
  return { requester, tech, manager, admin, now, ticket };
}
const row = (id: number) => db("work_orders").where({ id }).first();
const events = (id: number) => db("work_order_events").where({ work_order_id: id }).orderBy("id");
const notesOf = async (userId: number) => (await db("notifications").where({ user_id: userId })).map((n) => n.message as string);

describe("response SLA (level 1)", () => {
  it("escalates a ticket nobody picked up in time, records it, and tells managers and admins", async () => {
    const s = await scene();
    const id = await s.ticket({ response_due_at: new Date(s.now.getTime() - H), resolution_due_at: new Date(s.now.getTime() + 20 * H) });
    expect(await runSlaSweep(s.now)).toEqual({ responseEscalations: 1, resolutionEscalations: 0, autoClosed: 0 });
    expect(await row(id)).toMatchObject({ escalation_level: 1 });
    expect((await row(id)).escalated_at.getTime()).toBe(s.now.getTime());
    const ev = (await events(id)).at(-1)!;
    expect(ev).toMatchObject({ type: "ESCALATED", actor_id: null });
    expect(ev.message).toMatch(/level 1.*nobody was assigned/);
    expect((await notesOf(s.manager.id))[0]).toMatch(/ESCALATION level 1/);
    expect(await notesOf(s.admin.id)).toHaveLength(1);
    expect(outbox.map((m) => m.subject)).toHaveLength(2); // manager and admin, by email too
  });

  it("is idempotent: sweeping again does nothing new", async () => {
    const s = await scene();
    const id = await s.ticket({ response_due_at: new Date(s.now.getTime() - H), resolution_due_at: new Date(s.now.getTime() + 20 * H) });
    await runSlaSweep(s.now);
    expect(await runSlaSweep(new Date(s.now.getTime() + 60_000))).toEqual({ responseEscalations: 0, resolutionEscalations: 0, autoClosed: 0 });
    expect((await events(id)).filter((e) => e.type === "ESCALATED")).toHaveLength(1);
    expect(await notesOf(s.manager.id)).toHaveLength(1);
  });

  it("ignores tickets that were assigned in time, and tickets still within their deadline", async () => {
    const s = await scene();
    await s.ticket({ status: "ASSIGNED", responded_at: new Date(s.now.getTime() - 5 * H), response_due_at: new Date(s.now.getTime() - H), resolution_due_at: new Date(s.now.getTime() + 20 * H) });
    await s.ticket({ response_due_at: new Date(s.now.getTime() + H), resolution_due_at: new Date(s.now.getTime() + 20 * H) });
    expect(await runSlaSweep(s.now)).toEqual({ responseEscalations: 0, resolutionEscalations: 0, autoClosed: 0 });
  });
});

describe("resolution SLA (level 2)", () => {
  it("escalates an overdue in-progress ticket and tells the technician, managers and admins", async () => {
    const s = await scene();
    const id = await s.ticket({ status: "IN_PROGRESS", assignee_id: s.tech.id, responded_at: new Date(), resolution_due_at: new Date(s.now.getTime() - 2 * H) });
    expect((await runSlaSweep(s.now)).resolutionEscalations).toBe(1);
    expect(await row(id)).toMatchObject({ escalation_level: 2 });
    expect((await events(id)).at(-1)!.message).toMatch(/level 2.*resolution deadline passed/);
    for (const u of [s.tech, s.manager, s.admin]) expect((await notesOf(u.id))[0]).toMatch(/ESCALATION level 2/);
    expect(await notesOf(s.requester.id)).toHaveLength(0);
    expect(outbox).toHaveLength(3);
  });

  it("goes from level 1 to level 2 over time, one escalation each", async () => {
    const s = await scene();
    const id = await s.ticket({ response_due_at: new Date(s.now.getTime() - H), resolution_due_at: new Date(s.now.getTime() + 2 * H) });
    await runSlaSweep(s.now);
    expect((await row(id)).escalation_level).toBe(1);
    await runSlaSweep(new Date(s.now.getTime() + 3 * H));
    expect((await row(id)).escalation_level).toBe(2);
    expect((await events(id)).filter((e) => e.type === "ESCALATED")).toHaveLength(2);
  });

  it("a ticket that missed both goes straight to level 2, noting it was never assigned", async () => {
    const s = await scene();
    const id = await s.ticket({ response_due_at: new Date(s.now.getTime() - 50 * H), resolution_due_at: new Date(s.now.getTime() - H) });
    expect(await runSlaSweep(s.now)).toEqual({ responseEscalations: 0, resolutionEscalations: 1, autoClosed: 0 });
    expect((await row(id)).escalation_level).toBe(2);
    expect((await events(id)).at(-1)!.message).toMatch(/never assigned/);
  });

  it("never escalates a ticket whose clock is paused, or one that is already finished", async () => {
    const s = await scene();
    const overdue = new Date(s.now.getTime() - 5 * H);
    for (const status of ["ON_HOLD", "RESOLVED", "CLOSED", "CANCELLED"]) {
      await s.ticket({ status, resolution_due_at: overdue, response_due_at: overdue, resolved_at: s.now });
    }
    expect((await runSlaSweep(s.now)).resolutionEscalations).toBe(0);
  });

  it("a ticket that was on hold is not escalated once its deadlines have been moved by the hold", async () => {
    const s = await scene();
    const id = await s.ticket({ status: "ON_HOLD", assignee_id: s.tech.id, responded_at: new Date(), on_hold_since: new Date(Date.now() - 10 * H), resolution_due_at: new Date(Date.now() - 2 * H), response_due_at: new Date(Date.now() - 50 * H) });
    expect((await runSlaSweep(new Date())).resolutionEscalations).toBe(0); // paused: ignored while on hold
    const res = await request(app).post(`/api/v1/work-orders/${id}/transition`).set(s.tech.auth).send({ to: "IN_PROGRESS" }); // resume: +10h
    expect(res.status).toBe(200);
    expect((await runSlaSweep(new Date())).resolutionEscalations).toBe(0); // deadline is now ~8h in the future
    expect((await row(id)).escalation_level).toBe(0);
  });

  it("shows the escalation level on the ticket", async () => {
    const s = await scene();
    const id = await s.ticket({ status: "IN_PROGRESS", assignee_id: s.tech.id, resolution_due_at: new Date(Date.now() - H) });
    await runSlaSweep(new Date());
    const res = await request(app).get(`/api/v1/work-orders/${id}`).set(s.manager.auth);
    expect(res.body).toMatchObject({ escalationLevel: 2, sla: { resolution: "BREACHED", overdue: true } });
  });
});

describe("auto-close", () => {
  it("closes a ticket that was resolved more than 72 hours ago, and tells the people involved", async () => {
    const s = await scene();
    const id = await s.ticket({ status: "RESOLVED", assignee_id: s.tech.id, resolved_at: new Date(s.now.getTime() - AUTO_CLOSE_AFTER_MS - 60_000), resolution_due_at: new Date(s.now.getTime() + H) });
    expect((await runSlaSweep(s.now)).autoClosed).toBe(1);
    expect(await row(id)).toMatchObject({ status: "CLOSED" });
    expect((await row(id)).closed_at.getTime()).toBe(s.now.getTime());
    expect((await events(id)).at(-1)).toMatchObject({ type: "AUTO_CLOSED", from_status: "RESOLVED", to_status: "CLOSED" });
    expect((await notesOf(s.requester.id))[0]).toMatch(/closed automatically/);
    expect((await notesOf(s.tech.id))[0]).toMatch(/closed automatically/);
  });

  it("leaves a recently resolved ticket alone, and a reopened one is not touched", async () => {
    const s = await scene();
    const recent = await s.ticket({ status: "RESOLVED", resolved_at: new Date(s.now.getTime() - 71 * H) });
    const reopened = await s.ticket({ status: "IN_PROGRESS", resolved_at: null, resolution_due_at: new Date(s.now.getTime() + H) });
    expect((await runSlaSweep(s.now)).autoClosed).toBe(0);
    expect((await row(recent)).status).toBe("RESOLVED");
    expect((await row(reopened)).status).toBe("IN_PROGRESS");
  });
});

describe("robustness", () => {
  it("overlapping sweeps still escalate a ticket only once", async () => {
    const s = await scene();
    const id = await s.ticket({ response_due_at: new Date(s.now.getTime() - H), resolution_due_at: new Date(s.now.getTime() + 20 * H) });
    await Promise.all([runSlaSweep(s.now), runSlaSweep(s.now), runSlaSweep(s.now)]);
    expect((await events(id)).filter((e) => e.type === "ESCALATED")).toHaveLength(1);
    expect(await notesOf(s.manager.id)).toHaveLength(1);
  });

  it("an empty system is a no-op", async () => {
    expect(await runSlaSweep(new Date())).toEqual({ responseEscalations: 0, resolutionEscalations: 0, autoClosed: 0 });
  });
});

describe("scheduler", () => {
  it("runs immediately, then on every interval, and stops when asked", async () => {
    vi.useFakeTimers();
    try {
      const sweep = vi.fn().mockResolvedValue({ responseEscalations: 0, resolutionEscalations: 0, autoClosed: 0 });
      const scheduler = startSlaScheduler(60, sweep);
      await vi.advanceTimersByTimeAsync(0);
      expect(sweep).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(sweep).toHaveBeenCalledTimes(2);
      scheduler.stop();
      await vi.advanceTimersByTimeAsync(300_000);
      expect(sweep).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips a tick while the previous sweep is still running, and survives a crash", async () => {
    vi.useFakeTimers();
    try {
      let release!: () => void;
      const sweep = vi.fn().mockImplementationOnce(() => new Promise((r) => { release = () => r({}); })).mockRejectedValueOnce(new Error("db down")).mockResolvedValue({});
      const scheduler = startSlaScheduler(10, sweep);
      await vi.advanceTimersByTimeAsync(35_000); // three ticks arrive while the first sweep is still running
      expect(sweep).toHaveBeenCalledTimes(1);
      release();
      await vi.advanceTimersByTimeAsync(10_000); // second sweep crashes; the scheduler must carry on
      await vi.advanceTimersByTimeAsync(10_000);
      expect(sweep.mock.calls.length).toBeGreaterThanOrEqual(3);
      scheduler.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
