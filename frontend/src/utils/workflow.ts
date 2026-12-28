/**
 * Which buttons to show on a ticket. This mirrors the backend state machine (backend/src/modules/workOrders/
 * workOrder.stateMachine.ts) so people only see actions the server will accept. The server remains the authority: it
 * re-checks every move, so a mismatch here could only ever hide or show a button, never allow something forbidden.
 */
import type { Status, User, WorkOrder } from "../api/types";

export type Relation = "MANAGER" | "ASSIGNEE" | "REQUESTER";

export interface WorkflowAction {
  to: Status;
  label: string;
  /** "required": the person must write a reason. "optional": they may. "none": no note is asked for. */
  note: "required" | "optional" | "none";
  who: Relation[];
  danger?: boolean;
  notePrompt?: string;
}

export const ACTIONS: Record<Status, WorkflowAction[]> = {
  SUBMITTED: [{ to: "CANCELLED", label: "Cancel ticket", note: "optional", who: ["REQUESTER", "MANAGER"], danger: true, notePrompt: "Why are you cancelling? (optional)" }],
  ASSIGNED: [
    { to: "IN_PROGRESS", label: "Start work", note: "none", who: ["ASSIGNEE", "MANAGER"] },
    { to: "CANCELLED", label: "Cancel ticket", note: "required", who: ["MANAGER"], danger: true, notePrompt: "Why is this ticket being cancelled?" },
  ],
  IN_PROGRESS: [
    { to: "ON_HOLD", label: "Put on hold", note: "required", who: ["ASSIGNEE", "MANAGER"], notePrompt: "Why is it on hold? (e.g. waiting for a part)" },
    { to: "RESOLVED", label: "Mark resolved", note: "required", who: ["ASSIGNEE", "MANAGER"], notePrompt: "What was done to fix it?" },
    { to: "CANCELLED", label: "Cancel ticket", note: "required", who: ["MANAGER"], danger: true, notePrompt: "Why is this ticket being cancelled?" },
  ],
  ON_HOLD: [
    { to: "IN_PROGRESS", label: "Resume work", note: "none", who: ["ASSIGNEE", "MANAGER"] },
    { to: "CANCELLED", label: "Cancel ticket", note: "required", who: ["MANAGER"], danger: true, notePrompt: "Why is this ticket being cancelled?" },
  ],
  RESOLVED: [
    { to: "CLOSED", label: "Confirm it is fixed", note: "none", who: ["REQUESTER", "MANAGER"] },
    { to: "IN_PROGRESS", label: "Reopen", note: "required", who: ["REQUESTER", "MANAGER"], danger: true, notePrompt: "What is still wrong?" },
  ],
  CLOSED: [],
  CANCELLED: [],
};

export function relationsOf(ticket: Pick<WorkOrder, "requester" | "assignee">, user: Pick<User, "id" | "role">): Relation[] {
  const r: Relation[] = [];
  if (user.role === "MANAGER" || user.role === "ADMIN") r.push("MANAGER");
  if (ticket.assignee?.id === user.id) r.push("ASSIGNEE");
  if (ticket.requester.id === user.id) r.push("REQUESTER");
  return r;
}

export function availableActions(ticket: WorkOrder, user: Pick<User, "id" | "role">): WorkflowAction[] {
  const mine = relationsOf(ticket, user);
  return ACTIONS[ticket.status].filter((a) => a.who.some((w) => mine.includes(w)));
}

export const isManager = (user: Pick<User, "role">) => user.role === "MANAGER" || user.role === "ADMIN";
export const canAssign = (ticket: Pick<WorkOrder, "status">) => ["SUBMITTED", "ASSIGNED", "IN_PROGRESS"].includes(ticket.status);
export const canChangePriority = (ticket: Pick<WorkOrder, "status">) => ["SUBMITTED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD"].includes(ticket.status);
export const canComment = (ticket: Pick<WorkOrder, "status">) => !["CLOSED", "CANCELLED"].includes(ticket.status);
