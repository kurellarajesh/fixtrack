/**
 * The ticket workflow as data. Pure functions only: no database, no clock. The rules are here so they can be read in one
 * place and unit-tested exhaustively; the service just applies the side effects of an allowed move.
 */
import type { AuthUser } from "../users/user.types";
import type { Status } from "./workOrder.types";

/** How the person acting relates to the ticket. One person can be several of these at once. */
export type Relation = "MANAGER" | "ASSIGNEE" | "REQUESTER";

export interface TransitionRule {
  to: Status;
  /** Who may do it: any ONE of these relations is enough. */
  who: Relation[];
  /** "required" means the request must include a written reason. */
  note: "required" | "optional" | "none";
}

export const TRANSITIONS: Record<Status, TransitionRule[]> = {
  SUBMITTED: [{ to: "CANCELLED", who: ["REQUESTER", "MANAGER"], note: "optional" }],
  ASSIGNED: [
    { to: "IN_PROGRESS", who: ["ASSIGNEE", "MANAGER"], note: "none" },
    { to: "CANCELLED", who: ["MANAGER"], note: "required" },
  ],
  IN_PROGRESS: [
    { to: "ON_HOLD", who: ["ASSIGNEE", "MANAGER"], note: "required" }, // e.g. "waiting for a replacement part"
    { to: "RESOLVED", who: ["ASSIGNEE", "MANAGER"], note: "required" }, // resolution notes
    { to: "CANCELLED", who: ["MANAGER"], note: "required" },
  ],
  ON_HOLD: [
    { to: "IN_PROGRESS", who: ["ASSIGNEE", "MANAGER"], note: "none" },
    { to: "CANCELLED", who: ["MANAGER"], note: "required" },
  ],
  RESOLVED: [
    { to: "CLOSED", who: ["REQUESTER", "MANAGER"], note: "none" }, // the requester confirms the fix
    { to: "IN_PROGRESS", who: ["REQUESTER", "MANAGER"], note: "required" }, // reopen: the problem is not fixed
  ],
  CLOSED: [],
  CANCELLED: [],
};

export interface TicketFacts {
  status: Status;
  requester_id: number;
  assignee_id: number | null;
}

export const relationsOf = (ticket: TicketFacts, actor: AuthUser): Relation[] => {
  const r: Relation[] = [];
  if (actor.role === "MANAGER" || actor.role === "ADMIN") r.push("MANAGER");
  if (ticket.assignee_id === actor.id) r.push("ASSIGNEE");
  if (ticket.requester_id === actor.id) r.push("REQUESTER");
  return r;
};

export type TransitionCheck =
  | { ok: true; rule: TransitionRule }
  | { ok: false; kind: "invalid_move" | "not_allowed" | "note_required"; message: string };

export function checkTransition(ticket: TicketFacts, actor: AuthUser, to: Status, note: string | undefined): TransitionCheck {
  const rule = TRANSITIONS[ticket.status].find((r) => r.to === to);
  if (!rule) {
    const allowed = TRANSITIONS[ticket.status].map((r) => r.to);
    return {
      ok: false,
      kind: "invalid_move",
      message: `A ticket that is ${ticket.status} cannot become ${to}.${allowed.length ? ` It can become: ${allowed.join(", ")}.` : " It is final."}`,
    };
  }
  const mine = relationsOf(ticket, actor);
  if (!rule.who.some((w) => mine.includes(w))) {
    return { ok: false, kind: "not_allowed", message: `You are not allowed to move this ticket from ${ticket.status} to ${to}.` };
  }
  if (rule.note === "required" && !note?.trim()) {
    return { ok: false, kind: "note_required", message: `A written reason is required to move a ticket to ${to}.` };
  }
  return { ok: true, rule };
}

/** Statuses from which a ticket may be (re)assigned. ON_HOLD must be resumed first so the SLA clock accounting stays simple. */
export const ASSIGNABLE: Status[] = ["SUBMITTED", "ASSIGNED", "IN_PROGRESS"];
/** Statuses in which a priority change still makes sense. */
export const PRIORITY_CHANGEABLE: Status[] = ["SUBMITTED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD"];
/** Statuses that still accept comments. */
export const COMMENTABLE: Status[] = ["SUBMITTED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD", "RESOLVED"];
