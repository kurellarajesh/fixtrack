import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { rankTechnicians, specialtyMatch, type Candidate } from "../src/modules/workOrders/assignment";
import { makeBuilding, makeUser, makeWorkOrder, resetDb } from "./helpers";

const cand = (id: number, specialty: Candidate["specialty"], workload: number, openTickets = 0): Candidate => ({ id, name: `T${id}`, specialty, workload, openTickets });

describe("rankTechnicians (pure)", () => {
  it("classifies specialty matches", () => {
    expect(specialtyMatch("PLUMBING", "PLUMBING")).toBe("EXACT");
    expect(specialtyMatch("GENERAL", "PLUMBING")).toBe("GENERALIST");
    expect(specialtyMatch(null, "PLUMBING")).toBe("GENERALIST");
    expect(specialtyMatch("HVAC", "PLUMBING")).toBe("OTHER");
  });

  it("prefers a specialist over a less busy non-specialist", () => {
    const ranked = rankTechnicians("PLUMBING", [cand(1, "HVAC", 0), cand(2, "PLUMBING", 9)]);
    expect(ranked.map((r) => r.id)).toEqual([2, 1]);
  });

  it("prefers a generalist over someone with an unrelated specialty", () => {
    expect(rankTechnicians("PLUMBING", [cand(1, "HVAC", 0), cand(2, null, 5)]).map((r) => r.id)).toEqual([2, 1]);
  });

  it("among equals, prefers the lower priority-weighted workload", () => {
    expect(rankTechnicians("PLUMBING", [cand(1, "PLUMBING", 6), cand(2, "PLUMBING", 3)]).map((r) => r.id)).toEqual([2, 1]);
  });

  it("breaks exact ties by lowest id so the answer is stable", () => {
    expect(rankTechnicians("PLUMBING", [cand(7, "PLUMBING", 2), cand(3, "PLUMBING", 2)]).map((r) => r.id)).toEqual([3, 7]);
  });

  it("numbers the ranks from 1 and handles an empty list", () => {
    expect(rankTechnicians("HVAC", [cand(1, null, 0), cand(2, null, 1)]).map((r) => r.rank)).toEqual([1, 2]);
    expect(rankTechnicians("HVAC", [])).toEqual([]);
  });
});

describe("suggestions and auto-assign (API)", () => {
  const app = createApp();
  beforeEach(resetDb);
  afterAll(closeDb);

  async function scene() {
    const manager = await makeUser("MANAGER");
    const requester = await makeUser("REQUESTER");
    const plumber = await makeUser("TECHNICIAN", { specialty: "PLUMBING" });
    const busyPlumber = await makeUser("TECHNICIAN", { specialty: "PLUMBING" });
    const electrician = await makeUser("TECHNICIAN", { specialty: "ELECTRICAL" });
    const b = await makeBuilding();
    // busyPlumber already has a CRITICAL and a HIGH ticket (workload 7); plumber has one LOW (workload 1).
    await makeWorkOrder(requester.id, b, { assignee_id: busyPlumber.id, status: "IN_PROGRESS", priority: "CRITICAL" });
    await makeWorkOrder(requester.id, b, { assignee_id: busyPlumber.id, status: "ASSIGNED", priority: "HIGH" });
    await makeWorkOrder(requester.id, b, { assignee_id: plumber.id, status: "ON_HOLD", priority: "LOW" });
    await makeWorkOrder(requester.id, b, { assignee_id: plumber.id, status: "RESOLVED", priority: "CRITICAL" }); // finished work does not count
    const ticket = await makeWorkOrder(requester.id, b, { category: "PLUMBING" });
    return { manager, requester, plumber, busyPlumber, electrician, ticket };
  }
  const get = (a: { auth: Record<string, string> }, id: number) => request(app).get(`/api/v1/work-orders/${id}/suggestions`).set(a.auth);
  const auto = (a: { auth: Record<string, string> }, id: number) => request(app).post(`/api/v1/work-orders/${id}/auto-assign`).set(a.auth);

  it("ranks technicians by specialty and weighted workload, counting only unfinished work", async () => {
    const s = await scene();
    const res = await get(s.manager, s.ticket);
    expect(res.status).toBe(200);
    expect(res.body.map((r: { technician: { id: number } }) => r.technician.id)).toEqual([s.plumber.id, s.busyPlumber.id, s.electrician.id]);
    expect(res.body[0]).toMatchObject({ rank: 1, specialtyMatch: "EXACT", openTickets: 1, workload: 1 });
    expect(res.body[1]).toMatchObject({ openTickets: 2, workload: 7 });
    expect(res.body[2].specialtyMatch).toBe("OTHER");
  });

  it("leaves out inactive technicians and people who are not technicians", async () => {
    const s = await scene();
    await db("users").where({ id: s.plumber.id }).update({ is_active: 0 });
    const ids = (await get(s.manager, s.ticket)).body.map((r: { technician: { id: number } }) => r.technician.id);
    expect(ids).not.toContain(s.plumber.id);
    expect(ids).not.toContain(s.manager.id);
  });

  it("auto-assigns to the top suggestion and explains why in the timeline", async () => {
    const s = await scene();
    const res = await auto(s.manager, s.ticket);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "ASSIGNED", assignee: { id: s.plumber.id } });
    expect(res.body.events.at(-1).message).toMatch(/auto-assigned: plumbing specialist, 1 open ticket/);
  });

  it("on reassignment never picks the current assignee again", async () => {
    const s = await scene();
    await auto(s.manager, s.ticket); // -> plumber
    const again = await auto(s.manager, s.ticket);
    expect(again.body.assignee.id).toBe(s.busyPlumber.id);
  });

  it("explains when there is nobody to assign to", async () => {
    const m = await makeUser("MANAGER");
    const r = await makeUser("REQUESTER");
    const t = await makeWorkOrder(r.id, await makeBuilding());
    const res = await auto(m, t);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/no other active technician/);
    expect((await get(m, t)).body).toEqual([]);
  });

  it("is for managers only, and hides other people's tickets", async () => {
    const s = await scene();
    for (const who of [s.requester, s.plumber]) {
      expect((await get(who, s.ticket)).status).toBe(403);
      expect((await auto(who, s.ticket)).status).toBe(403);
    }
    expect((await get(s.manager, 99999)).status).toBe(404);
    expect((await auto(s.manager, 99999)).status).toBe(404);
  });

  it("will not auto-assign a ticket that is on hold or finished", async () => {
    const s = await scene();
    await db("work_orders").where({ id: s.ticket }).update({ status: "ON_HOLD" });
    expect((await auto(s.manager, s.ticket)).status).toBe(409);
  });
});
