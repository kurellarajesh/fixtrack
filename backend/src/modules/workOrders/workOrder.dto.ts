import { isBreached, minutesRemaining, slaState } from "../sla/sla.calculator";
import type { EventRow, Status, WorkOrderRow } from "./workOrder.types";

/** What a person sees for an SLA target. MET/BREACHED are final; the others describe a clock still running. */
export type SlaDisplay = "ON_TRACK" | "AT_RISK" | "BREACHED" | "MET" | "PAUSED" | "NOT_APPLICABLE";

const DONE: Status[] = ["RESOLVED", "CLOSED"];

export function responseDisplay(row: WorkOrderRow, now: Date): SlaDisplay {
  if (row.status === "CANCELLED") return "NOT_APPLICABLE";
  if (row.responded_at) return row.responded_at.getTime() <= row.response_due_at.getTime() ? "MET" : "BREACHED";
  if (row.status === "ON_HOLD") return "PAUSED";
  return slaState(now, row.created_at, row.response_due_at);
}

export function resolutionDisplay(row: WorkOrderRow, now: Date): SlaDisplay {
  if (row.status === "CANCELLED") return "NOT_APPLICABLE";
  if (DONE.includes(row.status) && row.resolved_at) return row.resolved_at.getTime() <= row.resolution_due_at.getTime() ? "MET" : "BREACHED";
  if (row.status === "ON_HOLD") return "PAUSED";
  return slaState(now, row.created_at, row.resolution_due_at);
}

export function toWorkOrderDto(row: WorkOrderRow, now: Date = new Date()) {
  const open = !DONE.includes(row.status) && row.status !== "CANCELLED";
  return {
    id: row.id,
    ticketNumber: row.ticket_number,
    title: row.title,
    description: row.description,
    building: { id: row.building_id, name: row.building_name },
    locationDetail: row.location_detail,
    category: row.category,
    priority: row.priority,
    status: row.status,
    requester: { id: row.requester_id, name: row.requester_name },
    assignee: row.assignee_id ? { id: row.assignee_id, name: row.assignee_name ?? "" } : null,
    responseDueAt: row.response_due_at.toISOString(),
    resolutionDueAt: row.resolution_due_at.toISOString(),
    respondedAt: row.responded_at?.toISOString() ?? null,
    resolvedAt: row.resolved_at?.toISOString() ?? null,
    closedAt: row.closed_at?.toISOString() ?? null,
    onHoldSince: row.on_hold_since?.toISOString() ?? null,
    escalationLevel: row.escalation_level,
    reopenCount: row.reopen_count,
    resolutionNotes: row.resolution_notes,
    sla: {
      response: responseDisplay(row, now),
      resolution: resolutionDisplay(row, now),
      // Null once the work is finished or the clock is paused: a countdown would be misleading.
      minutesToResolutionDue: open && row.status !== "ON_HOLD" ? minutesRemaining(now, row.resolution_due_at) : null,
      overdue: open && row.status !== "ON_HOLD" && isBreached(now, row.resolution_due_at),
    },
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export const toEventDto = (e: EventRow) => ({
  id: e.id,
  type: e.type,
  actor: e.actor_id ? { id: e.actor_id, name: e.actor_name ?? "" } : null, // null means the system did it
  fromStatus: e.from_status,
  toStatus: e.to_status,
  message: e.message,
  createdAt: e.created_at.toISOString(),
});

export type WorkOrderDto = ReturnType<typeof toWorkOrderDto>;
