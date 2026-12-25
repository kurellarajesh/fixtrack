import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { makeBuilding, makeUser, makeWorkOrder, resetDb } from "./helpers";

const app = createApp();
beforeEach(resetDb);
afterAll(closeDb);

const list = (auth: Record<string, string>, qs = "") => request(app).get(`/api/v1/work-orders${qs}`).set(auth);
const hours = (n: number) => n * 3600_000;

async function scene() {
  const [alice, bob, tech, otherTech, manager, admin] = await Promise.all(
    (["REQUESTER", "REQUESTER", "TECHNICIAN", "TECHNICIAN", "MANAGER", "ADMIN"] as const).map((r) => makeUser(r)),
  );
  const b = await makeBuilding();
  const aliceTicket = await makeWorkOrder(alice!.id, b, { title: "Alice: cold office", category: "HVAC" });
  const bobTicket = await makeWorkOrder(bob!.id, b, { title: "Bob: broken door", category: "CARPENTRY", assignee_id: tech!.id, status: "ASSIGNED" });
  const techReported = await makeWorkOrder(tech!.id, b, { title: "Tech: noisy pump" });
  return { alice: alice!, bob: bob!, tech: tech!, otherTech: otherTech!, manager: manager!, admin: admin!, b, aliceTicket, bobTicket, techReported };
}

describe("who can see which tickets", () => {
  it("a requester sees only their own", async () => {
    const s = await scene();
    const res = await list(s.alice.auth);
    expect(res.body.items.map((i: { title: string }) => i.title)).toEqual(["Alice: cold office"]);
    expect(res.body.total).toBe(1);
  });

  it("a technician sees what is assigned to them plus what they reported", async () => {
    const s = await scene();
    const titles = (await list(s.tech.auth)).body.items.map((i: { title: string }) => i.title).sort();
    expect(titles).toEqual(["Bob: broken door", "Tech: noisy pump"]);
    expect((await list(s.otherTech.auth)).body.total).toBe(0);
  });

  it("managers and admins see everything", async () => {
    const s = await scene();
    expect((await list(s.manager.auth)).body.total).toBe(3);
    expect((await list(s.admin.auth)).body.total).toBe(3);
  });

  it("someone else's ticket is 'not found', not 'forbidden', so its existence is not revealed", async () => {
    const s = await scene();
    const res = await request(app).get(`/api/v1/work-orders/${s.bobTicket}`).set(s.alice.auth);
    expect(res.status).toBe(404);
    expect((await request(app).get(`/api/v1/work-orders/${s.aliceTicket}`).set(s.alice.auth)).status).toBe(200);
    expect((await request(app).get(`/api/v1/work-orders/${s.bobTicket}`).set(s.tech.auth)).status).toBe(200); // assigned to them
    expect((await request(app).get(`/api/v1/work-orders/${s.aliceTicket}`).set(s.otherTech.auth)).status).toBe(404);
    expect((await request(app).get(`/api/v1/work-orders/${s.aliceTicket}`).set(s.manager.auth)).status).toBe(200);
  });

  it("a requester cannot widen their view with filters", async () => {
    const s = await scene();
    expect((await list(s.alice.auth, `?requesterId=${s.bob.id}`)).body.total).toBe(0);
    expect((await list(s.alice.auth, `?assigneeId=${s.tech.id}`)).body.total).toBe(0);
  });

  it("requires authentication and a valid id", async () => {
    const s = await scene();
    expect((await request(app).get("/api/v1/work-orders")).status).toBe(401);
    expect((await request(app).get("/api/v1/work-orders/abc").set(s.manager.auth)).status).toBe(400);
    expect((await request(app).get("/api/v1/work-orders/99999").set(s.manager.auth)).status).toBe(404);
  });
});

describe("filtering, searching, sorting and paging", () => {
  it("filters by status, category, assignee and 'mine'", async () => {
    const s = await scene();
    expect((await list(s.manager.auth, "?status=ASSIGNED")).body.items[0].title).toBe("Bob: broken door");
    expect((await list(s.manager.auth, "?category=HVAC")).body.total).toBe(1);
    expect((await list(s.manager.auth, `?assigneeId=${s.tech.id}`)).body.total).toBe(1);
    expect((await list(s.tech.auth, "?mine=true")).body.total).toBe(2);
    expect((await list(s.manager.auth, "?mine=true")).body.total).toBe(0);
  });

  it("searches title and ticket number, case-insensitively", async () => {
    const s = await scene();
    expect((await list(s.manager.auth, "?search=NOISY")).body.items.map((i: { title: string }) => i.title)).toEqual(["Tech: noisy pump"]);
    const number = (await request(app).get(`/api/v1/work-orders/${s.aliceTicket}`).set(s.manager.auth)).body.ticketNumber as string;
    expect((await list(s.manager.auth, `?search=${number}`)).body.total).toBe(1);
  });

  it("finds overdue tickets: open and past the resolution deadline", async () => {
    const s = await scene();
    await db("work_orders").where({ id: s.aliceTicket }).update({ resolution_due_at: new Date(Date.now() - hours(2)) });
    await db("work_orders").where({ id: s.bobTicket }).update({ resolution_due_at: new Date(Date.now() - hours(2)), status: "RESOLVED" }); // finished: not overdue
    const res = await list(s.manager.auth, "?overdue=true");
    expect(res.body.items.map((i: { id: number }) => i.id)).toEqual([s.aliceTicket]);
    expect(res.body.items[0].sla).toMatchObject({ overdue: true, resolution: "BREACHED" });
    expect(res.body.items[0].sla.minutesToResolutionDue).toBeLessThan(0);
  });

  it("sorts newest first by default, and by nearest deadline on request", async () => {
    const m = await makeUser("MANAGER");
    const r = await makeUser("REQUESTER");
    const b = await makeBuilding();
    const old = await makeWorkOrder(r.id, b, { title: "old", created_at: new Date(Date.now() - hours(10)), resolution_due_at: new Date(Date.now() + hours(50)) });
    const recent = await makeWorkOrder(r.id, b, { title: "recent", created_at: new Date(Date.now() - hours(1)), resolution_due_at: new Date(Date.now() + hours(2)) });
    const ids = async (sort?: string) => (await list(m.auth, sort ? `?sort=${sort}` : "")).body.items.map((i: { id: number }) => i.id);
    expect(await ids()).toEqual([recent, old]);
    expect(await ids("oldest")).toEqual([old, recent]);
    expect(await ids("dueSoonest")).toEqual([recent, old]);
  });

  it("paginates and reports the total", async () => {
    const m = await makeUser("MANAGER");
    const r = await makeUser("REQUESTER");
    const b = await makeBuilding();
    for (let i = 0; i < 5; i++) await makeWorkOrder(r.id, b);
    const p1 = (await list(m.auth, "?pageSize=2")).body;
    const p3 = (await list(m.auth, "?pageSize=2&page=3")).body;
    expect(p1).toMatchObject({ page: 1, pageSize: 2, total: 5 });
    expect(p1.items).toHaveLength(2);
    expect(p3.items).toHaveLength(1);
  });

  it("rejects invalid filter values", async () => {
    const m = await makeUser("MANAGER");
    for (const qs of ["?status=DONE", "?priority=URGENT", "?pageSize=500", "?sort=random", "?mine=yes"]) {
      expect((await list(m.auth, qs)).status).toBe(400);
    }
  });
});

describe("what a ticket shows", () => {
  it("includes names, the timeline and the SLA display state", async () => {
    const s = await scene();
    const res = await request(app).get(`/api/v1/work-orders/${s.bobTicket}`).set(s.manager.auth);
    expect(res.body.building.name).toMatch(/^Block A/);
    expect(res.body.requester.name).toContain("Requester");
    expect(res.body.assignee.id).toBe(s.tech.id);
    expect(Array.isArray(res.body.events)).toBe(true);
  });

  it("derives SLA states from the clock", async () => {
    const m = await makeUser("MANAGER");
    const r = await makeUser("REQUESTER");
    const b = await makeBuilding();
    const now = Date.now();
    const get = async (id: number) => (await request(app).get(`/api/v1/work-orders/${id}`).set(m.auth)).body.sla;

    // Nearly out of time -> AT_RISK; past the deadline -> BREACHED.
    const atRisk = await makeWorkOrder(r.id, b, { created_at: new Date(now - hours(70)), response_due_at: new Date(now - hours(60)), resolution_due_at: new Date(now + hours(2)), responded_at: new Date(now - hours(69)), status: "IN_PROGRESS" });
    expect(await get(atRisk)).toMatchObject({ response: "MET", resolution: "AT_RISK" });
    const breached = await makeWorkOrder(r.id, b, { created_at: new Date(now - hours(80)), resolution_due_at: new Date(now - hours(8)), status: "IN_PROGRESS" });
    expect(await get(breached)).toMatchObject({ resolution: "BREACHED", overdue: true });

    // Finished before the deadline -> MET, no countdown.
    const done = await makeWorkOrder(r.id, b, { status: "RESOLVED", resolved_at: new Date(now), resolution_due_at: new Date(now + hours(5)) });
    expect(await get(done)).toMatchObject({ resolution: "MET", minutesToResolutionDue: null, overdue: false });

    // Paused while on hold; cancelled tickets have no SLA.
    const hold = await makeWorkOrder(r.id, b, { status: "ON_HOLD", on_hold_since: new Date(now - hours(1)), resolution_due_at: new Date(now - hours(5)) });
    expect(await get(hold)).toMatchObject({ resolution: "PAUSED", overdue: false, minutesToResolutionDue: null });
    const cancelled = await makeWorkOrder(r.id, b, { status: "CANCELLED" });
    expect(await get(cancelled)).toMatchObject({ response: "NOT_APPLICABLE", resolution: "NOT_APPLICABLE" });
  });
});
