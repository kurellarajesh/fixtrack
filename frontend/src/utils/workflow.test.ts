import { describe, expect, it } from "vitest";
import { STATUSES, type Status, type WorkOrder } from "../api/types";
import { ACTIONS, availableActions, canAssign, canChangePriority, canComment, relationsOf } from "./workflow";

const ticket = (status: Status, over: Partial<WorkOrder> = {}) =>
  ({ status, requester: { id: 1, name: "R" }, assignee: { id: 2, name: "T" }, ...over }) as WorkOrder;
const REQUESTER = { id: 1, role: "REQUESTER" } as const;
const TECH = { id: 2, role: "TECHNICIAN" } as const;
const MANAGER = { id: 3, role: "MANAGER" } as const;
const STRANGER = { id: 9, role: "TECHNICIAN" } as const;
const targets = (status: Status, user: Parameters<typeof availableActions>[1]) => availableActions(ticket(status), user).map((a) => a.to);

describe("relations", () => {
  it("derives how a person relates to a ticket", () => {
    expect(relationsOf(ticket("ASSIGNED"), REQUESTER)).toEqual(["REQUESTER"]);
    expect(relationsOf(ticket("ASSIGNED"), TECH)).toEqual(["ASSIGNEE"]);
    expect(relationsOf(ticket("ASSIGNED"), MANAGER)).toEqual(["MANAGER"]);
    expect(relationsOf(ticket("ASSIGNED"), STRANGER)).toEqual([]);
    expect(relationsOf(ticket("ASSIGNED", { assignee: null }), TECH)).toEqual([]);
  });
});

describe("which buttons each person sees", () => {
  it("the requester can cancel only an unassigned ticket, confirm or reopen a resolved one", () => {
    expect(targets("SUBMITTED", REQUESTER)).toEqual(["CANCELLED"]);
    expect(targets("ASSIGNED", REQUESTER)).toEqual([]);
    expect(targets("RESOLVED", REQUESTER)).toEqual(["CLOSED", "IN_PROGRESS"]);
  });

  it("the technician works the ticket but cannot cancel it or close their own work", () => {
    expect(targets("ASSIGNED", TECH)).toEqual(["IN_PROGRESS"]);
    expect(targets("IN_PROGRESS", TECH)).toEqual(["ON_HOLD", "RESOLVED"]);
    expect(targets("ON_HOLD", TECH)).toEqual(["IN_PROGRESS"]);
    expect(targets("RESOLVED", TECH)).toEqual([]);
  });

  it("the manager can do everything the others can, plus cancel", () => {
    expect(targets("ASSIGNED", MANAGER)).toEqual(["IN_PROGRESS", "CANCELLED"]);
    expect(targets("IN_PROGRESS", MANAGER)).toEqual(["ON_HOLD", "RESOLVED", "CANCELLED"]);
    expect(targets("RESOLVED", MANAGER)).toEqual(["CLOSED", "IN_PROGRESS"]);
  });

  it("someone unrelated sees nothing, and finished tickets offer nothing to anyone", () => {
    for (const s of STATUSES) expect(targets(s, STRANGER)).toEqual([]);
    for (const s of ["CLOSED", "CANCELLED"] as const) expect(targets(s, MANAGER)).toEqual([]);
  });

  it("flags the destructive actions and asks for a reason where one is required", () => {
    const required = ["ON_HOLD", "RESOLVED"].flatMap((to) => Object.values(ACTIONS).flat().filter((a) => a.to === to));
    expect(required.every((a) => a.note === "required")).toBe(true);
    expect(Object.values(ACTIONS).flat().filter((a) => a.label === "Reopen").every((a) => a.note === "required" && a.danger)).toBe(true);
    expect(ACTIONS.SUBMITTED[0]!.note).toBe("optional");
  });

  it("every action that needs a reason has a prompt to show", () => {
    for (const a of Object.values(ACTIONS).flat()) if (a.note !== "none") expect(a.notePrompt, a.label).toBeTruthy();
  });
});

describe("other rules", () => {
  it("assignment, priority changes and comments are limited by status", () => {
    expect(canAssign(ticket("SUBMITTED"))).toBe(true);
    expect(canAssign(ticket("ON_HOLD"))).toBe(false);
    expect(canChangePriority(ticket("ON_HOLD"))).toBe(true);
    expect(canChangePriority(ticket("RESOLVED"))).toBe(false);
    expect(canComment(ticket("RESOLVED"))).toBe(true);
    expect(canComment(ticket("CLOSED"))).toBe(false);
  });
});
