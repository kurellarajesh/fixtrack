import type { Status, WorkOrder } from "../api/types";

export const makeTicket = (over: Partial<WorkOrder> = {}): WorkOrder => ({
  id: 7, ticketNumber: "WO-2026-00007", title: "Tap running in the kitchenette", description: "The cold tap cannot be turned off.",
  building: { id: 1, name: "Main Tower" }, locationDetail: "Level 3", category: "PLUMBING", priority: "MEDIUM", status: "SUBMITTED",
  requester: { id: 1, name: "Priya Requester" }, assignee: null,
  responseDueAt: "2026-03-02T17:00:00Z", resolutionDueAt: "2026-03-05T09:00:00Z", respondedAt: null, resolvedAt: null, closedAt: null, onHoldSince: null,
  escalationLevel: 0, reopenCount: 0, resolutionNotes: null,
  sla: { response: "ON_TRACK", resolution: "ON_TRACK", minutesToResolutionDue: 150, overdue: false },
  createdAt: "2026-03-02T09:00:00Z", updatedAt: "2026-03-02T09:00:00Z",
  events: [{ id: 1, type: "CREATED", actor: { id: 1, name: "Priya Requester" }, fromStatus: null, toStatus: "SUBMITTED", message: "Ticket created.", createdAt: "2026-03-02T09:00:00Z" }],
  ...over,
});

export const inStatus = (status: Status, over: Partial<WorkOrder> = {}) => makeTicket({ status, assignee: { id: 2, name: "Pavan Plumber" }, ...over });
