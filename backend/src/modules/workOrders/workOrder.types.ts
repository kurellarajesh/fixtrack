import type { Priority } from "../sla/sla.defaults";
import type { Category } from "../users/user.types";

export const STATUSES = ["SUBMITTED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD", "RESOLVED", "CLOSED", "CANCELLED"] as const;
export type Status = (typeof STATUSES)[number];

/** Statuses in which a ticket still needs attention and its SLA clock is relevant. */
export const OPEN_STATUSES: Status[] = ["SUBMITTED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD"];

export type EventType = "CREATED" | "ASSIGNED" | "STATUS_CHANGED" | "COMMENT" | "PRIORITY_CHANGED" | "ESCALATED" | "AUTO_CLOSED" | "REOPENED";

/** A `work_orders` row joined with the names we show next to it. */
export interface WorkOrderRow {
  id: number;
  ticket_number: string;
  title: string;
  description: string;
  building_id: number;
  building_name: string;
  location_detail: string;
  category: Category;
  priority: Priority;
  status: Status;
  requester_id: number;
  requester_name: string;
  assignee_id: number | null;
  assignee_name: string | null;
  response_due_at: Date;
  resolution_due_at: Date;
  responded_at: Date | null;
  on_hold_since: Date | null;
  paused_ms_total: number;
  escalation_level: number;
  escalated_at: Date | null;
  resolved_at: Date | null;
  closed_at: Date | null;
  resolution_notes: string | null;
  reopen_count: number;
  created_at: Date;
  updated_at: Date;
}

export interface EventRow {
  id: number;
  work_order_id: number;
  actor_id: number | null;
  actor_name: string | null;
  type: EventType;
  from_status: Status | null;
  to_status: Status | null;
  message: string;
  created_at: Date;
}
