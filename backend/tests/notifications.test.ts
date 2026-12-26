import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { notificationService } from "../src/modules/notifications/notification.service";
import { outbox } from "../src/utils/mailer";
import { makeBuilding, makeUser, makeWorkOrder, resetDb } from "./helpers";

const app = createApp();
beforeEach(async () => {
  await resetDb();
  outbox.length = 0;
});
afterAll(closeDb);

const messagesFor = async (userId: number) => (await db("notifications").where({ user_id: userId }).orderBy("id")).map((n) => n.message as string);
type A = { auth: Record<string, string>; id: number };
const post = (a: A, path: string, body: object = {}) => request(app).post(`/api/v1/work-orders${path}`).set(a.auth).send(body);

async function scene() {
  const requester = await makeUser("REQUESTER");
  const tech = await makeUser("TECHNICIAN");
  const manager = await makeUser("MANAGER");
  const admin = await makeUser("ADMIN");
  const building = await makeBuilding();
  const id = await makeWorkOrder(requester.id, building, { title: "Broken lift", ticket_number: "WO-2026-00042" });
  return { requester, tech, manager, admin, building, id };
}

describe("who is notified, and who is not", () => {
  it("tells managers and admins about a new ticket, but not the person who raised it", async () => {
    const m = await makeUser("MANAGER");
    const a = await makeUser("ADMIN");
    const r = await makeUser("REQUESTER");
    const b = await makeBuilding();
    await post(r, "", { title: "Flooded basement", description: "Water everywhere", buildingId: b, category: "PLUMBING" });
    expect((await messagesFor(m.id))[0]).toMatch(/New MEDIUM ticket .*Flooded basement.* needs triage/);
    expect(await messagesFor(a.id)).toHaveLength(1);
    expect(await messagesFor(r.id)).toHaveLength(0);
  });

  it("does not notify a manager about a ticket they created themselves", async () => {
    const m = await makeUser("MANAGER");
    await post(m, "", { title: "Check boiler", description: "Routine check", buildingId: await makeBuilding(), category: "HVAC" });
    expect(await messagesFor(m.id)).toHaveLength(0);
  });

  it("assigning notifies the technician (also by email) and, the first time, the requester", async () => {
    const s = await scene();
    await post(s.manager, `/${s.id}/assign`, { assigneeId: s.tech.id });
    expect((await messagesFor(s.tech.id))[0]).toMatch(/You were assigned ticket WO-2026-00042/);
    expect((await messagesFor(s.requester.id))[0]).toMatch(/was assigned to Technician User\d+/);
    expect(outbox.map((m) => m.subject)).toEqual(["Assigned: WO-2026-00042"]);
    expect(outbox[0]!.to).toBe(s.tech.email);

    const tech2 = await makeUser("TECHNICIAN");
    await post(s.manager, `/${s.id}/assign`, { assigneeId: tech2.id });
    expect(await messagesFor(tech2.id)).toHaveLength(1);
    expect(await messagesFor(s.requester.id)).toHaveLength(1); // not told again on reassignment
  });

  it("tells the requester when the work starts, is held, and is resolved", async () => {
    const s = await scene();
    await post(s.manager, `/${s.id}/assign`, { assigneeId: s.tech.id });
    await post(s.tech, `/${s.id}/transition`, { to: "IN_PROGRESS" });
    await post(s.tech, `/${s.id}/transition`, { to: "ON_HOLD", note: "waiting for a motor" });
    await post(s.tech, `/${s.id}/transition`, { to: "IN_PROGRESS" });
    await post(s.tech, `/${s.id}/transition`, { to: "RESOLVED", note: "Motor replaced" });
    const msgs = await messagesFor(s.requester.id);
    expect(msgs[1]).toMatch(/Work started/);
    expect(msgs[2]).toMatch(/on hold.*waiting for a motor/);
    expect(msgs[3]).toMatch(/Work resumed/);
    expect(msgs[4]).toMatch(/resolved\. Please confirm.*Motor replaced/);
  });

  it("tells the technician and managers when a resolved ticket is reopened", async () => {
    const s = await scene();
    await db("work_orders").where({ id: s.id }).update({ status: "RESOLVED", assignee_id: s.tech.id });
    await post(s.requester, `/${s.id}/transition`, { to: "IN_PROGRESS", note: "Still stuck between floors" });
    expect((await messagesFor(s.tech.id)).at(-1)).toMatch(/reopened.*Still stuck/);
    expect((await messagesFor(s.manager.id)).at(-1)).toMatch(/reopened/);
  });

  it("comments notify the other participants, not the commenter", async () => {
    const s = await scene();
    await db("work_orders").where({ id: s.id }).update({ status: "IN_PROGRESS", assignee_id: s.tech.id });
    await post(s.requester, `/${s.id}/comments`, { message: "It is stuck again." });
    expect((await messagesFor(s.tech.id)).at(-1)).toMatch(/New comment.*It is stuck again/);
    expect(await messagesFor(s.requester.id)).toHaveLength(0);
  });

  it("truncates long comment previews", async () => {
    const s = await scene();
    await db("work_orders").where({ id: s.id }).update({ status: "IN_PROGRESS", assignee_id: s.tech.id });
    await post(s.requester, `/${s.id}/comments`, { message: "x".repeat(300) });
    expect((await messagesFor(s.tech.id)).at(-1)!.length).toBeLessThan(200);
  });

  it("priority changes notify the requester and technician", async () => {
    const s = await scene();
    await db("work_orders").where({ id: s.id }).update({ assignee_id: s.tech.id, status: "ASSIGNED" });
    await request(app).put(`/api/v1/work-orders/${s.id}/priority`).set(s.manager.auth).send({ priority: "HIGH" });
    expect((await messagesFor(s.requester.id)).at(-1)).toMatch(/changed from MEDIUM to HIGH/);
    expect((await messagesFor(s.tech.id)).at(-1)).toMatch(/changed from MEDIUM to HIGH/);
  });

  it("never notifies deactivated users and ignores missing recipients", async () => {
    const s = await scene();
    await db("users").where({ id: s.tech.id }).update({ is_active: 0 });
    await notificationService.notify([s.tech.id, null, undefined], { workOrderId: s.id, type: "COMMENT", message: "hello" });
    expect(await messagesFor(s.tech.id)).toHaveLength(0);
  });

  it("a notification failure never breaks the action that caused it", async () => {
    const s = await scene();
    await db.raw("RENAME TABLE notifications TO notifications_gone");
    try {
      const res = await post(s.manager, `/${s.id}/assign`, { assigneeId: s.tech.id });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe("ASSIGNED");
    } finally {
      await db.raw("RENAME TABLE notifications_gone TO notifications");
    }
  });
});

describe("the notifications API", () => {
  const get = (u: A, path = "") => request(app).get(`/api/v1/notifications${path}`).set(u.auth);

  it("lists my notifications newest first, with an unread count", async () => {
    const s = await scene();
    for (const m of ["first", "second", "third"]) await notificationService.notify([s.tech.id], { workOrderId: s.id, type: "COMMENT", message: m });
    const res = await get(s.tech);
    expect(res.body.items.map((n: { message: string }) => n.message)).toEqual(["third", "second", "first"]);
    expect(res.body.total).toBe(3);
    expect((await get(s.tech, "/unread-count")).body).toEqual({ count: 3 });
    expect((await get(s.requester, "/unread-count")).body).toEqual({ count: 0 });
  });

  it("marks one as read, filters unread, and marks all as read", async () => {
    const s = await scene();
    for (const m of ["a", "b", "c"]) await notificationService.notify([s.tech.id], { workOrderId: s.id, type: "COMMENT", message: m });
    const items = (await get(s.tech)).body.items;
    expect((await request(app).post(`/api/v1/notifications/${items[0].id}/read`).set(s.tech.auth)).status).toBe(204);
    expect((await get(s.tech, "?unreadOnly=true")).body.total).toBe(2);
    expect((await request(app).post("/api/v1/notifications/read-all").set(s.tech.auth)).body).toEqual({ updated: 2 });
    expect((await get(s.tech, "/unread-count")).body.count).toBe(0);
  });

  it("will not let you read someone else's notification", async () => {
    const s = await scene();
    await notificationService.notify([s.tech.id], { workOrderId: s.id, type: "COMMENT", message: "private" });
    const id = (await get(s.tech)).body.items[0].id;
    expect((await request(app).post(`/api/v1/notifications/${id}/read`).set(s.requester.auth)).status).toBe(404);
    expect((await get(s.tech, "/unread-count")).body.count).toBe(1);
  });

  it("requires authentication and paginates", async () => {
    const s = await scene();
    expect((await request(app).get("/api/v1/notifications")).status).toBe(401);
    for (let i = 0; i < 5; i++) await notificationService.notify([s.tech.id], { workOrderId: s.id, type: "COMMENT", message: `n${i}` });
    const page = (await get(s.tech, "?pageSize=2&page=3")).body;
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(5);
  });
});
