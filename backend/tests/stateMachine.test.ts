import { describe, expect, it } from "vitest";
import type { AuthUser } from "../src/modules/users/user.types";
import { TRANSITIONS, checkTransition, relationsOf } from "../src/modules/workOrders/workOrder.stateMachine";
import { STATUSES, type Status } from "../src/modules/workOrders/workOrder.types";

const user = (id: number, role: AuthUser["role"]): AuthUser => ({ id, email: "x", role, firstName: "A", lastName: "B" });
const REQUESTER = user(1, "REQUESTER");
const TECH = user(2, "TECHNICIAN");
const MANAGER = user(3, "MANAGER");
const ADMIN = user(4, "ADMIN");
const STRANGER = user(5, "TECHNICIAN");
const ticket = (status: Status) => ({ status, requester_id: 1, assignee_id: 2 });

describe("relations", () => {
  it("derives how a person relates to a ticket", () => {
    expect(relationsOf(ticket("ASSIGNED"), REQUESTER)).toEqual(["REQUESTER"]);
    expect(relationsOf(ticket("ASSIGNED"), TECH)).toEqual(["ASSIGNEE"]);
    expect(relationsOf(ticket("ASSIGNED"), MANAGER)).toEqual(["MANAGER"]);
    expect(relationsOf(ticket("ASSIGNED"), STRANGER)).toEqual([]);
    // A technician who reported a ticket they are also assigned to is both.
    expect(relationsOf({ status: "ASSIGNED", requester_id: 2, assignee_id: 2 }, TECH).sort()).toEqual(["ASSIGNEE", "REQUESTER"]);
  });
});

describe("the happy path", () => {
  const ok = (status: Status, actor: AuthUser, to: Status, note?: string) => checkTransition(ticket(status), actor, to, note).ok;

  it("walks SUBMITTED -> ... -> CLOSED with the right people", () => {
    expect(ok("ASSIGNED", TECH, "IN_PROGRESS")).toBe(true);
    expect(ok("IN_PROGRESS", TECH, "ON_HOLD", "waiting for a part")).toBe(true);
    expect(ok("ON_HOLD", TECH, "IN_PROGRESS")).toBe(true);
    expect(ok("IN_PROGRESS", TECH, "RESOLVED", "replaced the valve")).toBe(true);
    expect(ok("RESOLVED", REQUESTER, "CLOSED")).toBe(true);
  });

  it("lets the requester cancel only while the ticket is still unassigned", () => {
    expect(ok("SUBMITTED", REQUESTER, "CANCELLED")).toBe(true);
    expect(ok("ASSIGNED", REQUESTER, "CANCELLED", "changed my mind")).toBe(false);
    expect(ok("ASSIGNED", MANAGER, "CANCELLED", "duplicate")).toBe(true);
  });

  it("lets the requester or a manager reopen a resolved ticket, but not the technician", () => {
    expect(ok("RESOLVED", REQUESTER, "IN_PROGRESS", "still leaking")).toBe(true);
    expect(ok("RESOLVED", MANAGER, "IN_PROGRESS", "still leaking")).toBe(true);
    expect(ok("RESOLVED", TECH, "IN_PROGRESS", "x")).toBe(false);
    expect(ok("RESOLVED", TECH, "CLOSED")).toBe(false); // the technician cannot close their own work
  });

  it("treats admins like managers", () => {
    expect(ok("ASSIGNED", ADMIN, "IN_PROGRESS")).toBe(true);
  });
});

describe("rejections", () => {
  it("explains an impossible move and lists what is possible", () => {
    const r = checkTransition(ticket("SUBMITTED"), MANAGER, "RESOLVED", "x");
    expect(r).toMatchObject({ ok: false, kind: "invalid_move" });
    expect((r as { message: string }).message).toContain("CANCELLED");
  });

  it("refuses people with no relation to the ticket", () => {
    expect(checkTransition(ticket("ASSIGNED"), STRANGER, "IN_PROGRESS", undefined)).toMatchObject({ ok: false, kind: "not_allowed" });
  });

  it("requires a written reason where the rules say so, and rejects blank ones", () => {
    for (const [from, to] of [["IN_PROGRESS", "ON_HOLD"], ["IN_PROGRESS", "RESOLVED"], ["RESOLVED", "IN_PROGRESS"], ["ASSIGNED", "CANCELLED"]] as [Status, Status][]) {
      expect(checkTransition(ticket(from), MANAGER, to, undefined)).toMatchObject({ ok: false, kind: "note_required" });
      expect(checkTransition(ticket(from), MANAGER, to, "   ")).toMatchObject({ ok: false, kind: "note_required" });
    }
  });

  it("treats CLOSED and CANCELLED as final", () => {
    for (const final of ["CLOSED", "CANCELLED"] as const) {
      for (const to of STATUSES) expect(checkTransition(ticket(final), ADMIN, to, "x")).toMatchObject({ ok: false, kind: "invalid_move" });
    }
  });
});

describe("the rule table itself", () => {
  it("never lets a ticket move to its own status or back to SUBMITTED", () => {
    for (const from of STATUSES) {
      for (const rule of TRANSITIONS[from]) {
        expect(rule.to).not.toBe(from);
        expect(rule.to).not.toBe("SUBMITTED");
      }
    }
  });

  it("gives every rule at least one person who may perform it", () => {
    for (const from of STATUSES) for (const rule of TRANSITIONS[from]) expect(rule.who.length).toBeGreaterThan(0);
  });

  it("every non-final status has a way forward", () => {
    for (const from of STATUSES.filter((s) => s !== "CLOSED" && s !== "CANCELLED")) expect(TRANSITIONS[from].length).toBeGreaterThan(0);
  });
});
