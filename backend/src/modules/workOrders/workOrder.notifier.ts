/**
 * Who hears about what. Kept in one place so the policy is easy to read and change. Every call is fire-and-forget safe:
 * notificationService never throws.
 */
import { notificationService } from "../notifications/notification.service";
import type { Priority } from "../sla/sla.defaults";
import type { Status } from "./workOrder.types";

interface Ticket {
  id: number;
  ticket_number: string;
  title: string;
  requester_id: number;
  assignee_id: number | null;
}

const label = (t: Ticket) => `${t.ticket_number} "${t.title}"`;

export const notifier = {
  async newTicket(t: Ticket, priority: Priority, actorId: number) {
    await notificationService.notify(await notificationService.managerIds(), {
      workOrderId: t.id, type: "NEW_TICKET", message: `New ${priority} ticket ${label(t)} needs triage.`,
    }, actorId);
  },

  async assigned(t: Ticket, assigneeId: number, assigneeName: string, firstAssignment: boolean, actorId: number) {
    await notificationService.notify([assigneeId], {
      workOrderId: t.id, type: "ASSIGNED", message: `You were assigned ticket ${label(t)}.`, email: { subject: `Assigned: ${t.ticket_number}` },
    }, actorId);
    if (firstAssignment) {
      await notificationService.notify([t.requester_id], { workOrderId: t.id, type: "ASSIGNED", message: `Your ticket ${label(t)} was assigned to ${assigneeName}.` }, actorId);
    }
  },

  async statusChanged(t: Ticket, from: Status, to: Status, actorId: number, note?: string) {
    const why = note?.trim() ? ` Note: ${note.trim()}` : "";
    const managers = () => notificationService.managerIds();
    if (from === "RESOLVED" && to === "IN_PROGRESS") {
      await notificationService.notify([t.assignee_id, ...(await managers())], { workOrderId: t.id, type: "STATUS", message: `Ticket ${label(t)} was reopened.${why}` }, actorId);
    } else if (to === "IN_PROGRESS") {
      await notificationService.notify([t.requester_id], { workOrderId: t.id, type: "STATUS", message: `Work ${from === "ON_HOLD" ? "resumed" : "started"} on ${label(t)}.` }, actorId);
    } else if (to === "ON_HOLD") {
      await notificationService.notify([t.requester_id, ...(await managers())], { workOrderId: t.id, type: "STATUS", message: `Ticket ${label(t)} is on hold.${why}` }, actorId);
    } else if (to === "RESOLVED") {
      await notificationService.notify([t.requester_id], { workOrderId: t.id, type: "STATUS", message: `Ticket ${label(t)} was resolved. Please confirm it is fixed, or reopen it.${why}` }, actorId);
    } else if (to === "CLOSED") {
      await notificationService.notify([t.assignee_id], { workOrderId: t.id, type: "STATUS", message: `Ticket ${label(t)} was closed.` }, actorId);
    } else if (to === "CANCELLED") {
      await notificationService.notify([t.requester_id, t.assignee_id], { workOrderId: t.id, type: "STATUS", message: `Ticket ${label(t)} was cancelled.${why}` }, actorId);
    }
  },

  async commented(t: Ticket, actorId: number, text: string) {
    const preview = text.length > 80 ? `${text.slice(0, 77)}...` : text;
    await notificationService.notify([t.requester_id, t.assignee_id], { workOrderId: t.id, type: "COMMENT", message: `New comment on ${label(t)}: "${preview}"` }, actorId);
  },

  async priorityChanged(t: Ticket, from: Priority, to: Priority, actorId: number) {
    await notificationService.notify([t.requester_id, t.assignee_id], { workOrderId: t.id, type: "PRIORITY", message: `Priority of ${label(t)} changed from ${from} to ${to}.` }, actorId);
  },

  async escalated(t: Ticket, level: 1 | 2) {
    const reason = level === 1 ? "has not been assigned within its response target" : "has missed its resolution deadline";
    const message = `ESCALATION level ${level}: ticket ${label(t)} ${reason}.`;
    const recipients = level === 1 ? await notificationService.managerIds() : [t.assignee_id, ...(await notificationService.managerIds())];
    await notificationService.notify(recipients, { workOrderId: t.id, type: "ESCALATION", message, email: { subject: `Escalation: ${t.ticket_number}` } });
  },

  async autoClosed(t: Ticket) {
    await notificationService.notify([t.requester_id, t.assignee_id], { workOrderId: t.id, type: "AUTO_CLOSED", message: `Ticket ${label(t)} was closed automatically because the fix was not disputed for 72 hours.` });
  },
};
