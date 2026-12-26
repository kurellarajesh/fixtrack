import type { Knex } from "knex";
import { db } from "../../db/knex";
import { badRequest, conflict, forbidden, notFound } from "../../utils/errors";
import { logger } from "../../utils/logger";
import { addMinutes } from "../sla/sla.calculator";
import type { Priority } from "../sla/sla.defaults";
import { slaService } from "../sla/sla.service";
import type { AuthUser } from "../users/user.types";
import { explain, rankTechnicians } from "./assignment";
import { notifier } from "./workOrder.notifier";
import { workOrderRepository } from "./workOrder.repository";
import { workOrderService } from "./workOrder.service";
import { ASSIGNABLE, COMMENTABLE, PRIORITY_CHANGEABLE, checkTransition } from "./workOrder.stateMachine";
import type { Status, WorkOrderRow } from "./workOrder.types";

type Trx = Knex.Transaction;

/**
 * Load the ticket and lock its row for the rest of the transaction. Two people acting on the same ticket at the same
 * moment (e.g. a manager cancels while the technician resolves) are processed one after the other, never interleaved.
 * A ticket the actor may not see is "not found".
 */
async function lockVisible(trx: Trx, id: number, actor: AuthUser): Promise<WorkOrderRow> {
  const locked = await trx("work_orders").where({ id }).forUpdate().first();
  const row = locked ? await workOrderRepository.findVisible(id, actor) : undefined;
  if (!locked || !row) throw notFound("Work order not found.");
  return { ...row, ...locked } as WorkOrderRow; // the locked columns are the freshest copy
}

export const workOrderWorkflow = {
  /** Assign or reassign a ticket to an active technician. Managers and admins only. */
  async assign(actor: AuthUser, id: number, assigneeId: number, now: Date = new Date(), reason?: string) {
    if (actor.role !== "MANAGER" && actor.role !== "ADMIN") throw forbidden("Only managers can assign tickets.");
    const tech = await db("users").where({ id: assigneeId }).first();
    if (!tech || tech.role !== "TECHNICIAN" || !tech.is_active) {
      throw badRequest("The assignee must be an active technician.", [{ field: "assigneeId", message: "The assignee must be an active technician." }]);
    }

    const before = await db.transaction(async (trx) => {
      const t = await lockVisible(trx, id, actor);
      if (!ASSIGNABLE.includes(t.status)) throw conflict(`A ticket that is ${t.status} cannot be assigned. ${t.status === "ON_HOLD" ? "Resume it first." : ""}`.trim());
      if (t.assignee_id === assigneeId && t.status !== "SUBMITTED") throw conflict("The ticket is already assigned to that technician.");

      // First assignment means the response SLA is met; a reassignment sends the ticket back to ASSIGNED for the new person to start.
      await trx("work_orders").where({ id }).update({ assignee_id: assigneeId, status: "ASSIGNED", responded_at: t.responded_at ?? now });
      const who = `${tech.first_name} ${tech.last_name}`.trim();
      await workOrderRepository.addEvent(trx, {
        workOrderId: id, actorId: actor.id, type: "ASSIGNED", fromStatus: t.status, toStatus: "ASSIGNED",
        message: `${t.assignee_id ? "Reassigned" : "Assigned"} to ${who}${reason ? ` (${reason})` : ""}.`, at: now,
      });
      return { ticket: t, who };
    });
    await notifier.assigned({ ...before.ticket, assignee_id: assigneeId }, assigneeId, before.who, before.ticket.assignee_id === null, actor.id);
    logger.info({ workOrderId: id, assigneeId, actorId: actor.id }, "Work order assigned");
    return workOrderService.get(actor, id, now);
  },

  /** Move a ticket along the workflow. All the rules live in the state machine; this applies the side effects. */
  async transition(actor: AuthUser, id: number, to: Status, note: string | undefined, now: Date = new Date()) {
    const ticket = await db.transaction(async (trx) => {
      const t = await lockVisible(trx, id, actor);
      const check = checkTransition(t, actor, to, note);
      if (!check.ok) {
        if (check.kind === "invalid_move") throw conflict(check.message);
        if (check.kind === "not_allowed") throw forbidden(check.message);
        throw badRequest(check.message, [{ field: "note", message: check.message }]);
      }

      const changes: Record<string, unknown> = { status: to };
      let eventType: "STATUS_CHANGED" | "REOPENED" = "STATUS_CHANGED";
      let message = note?.trim() ? `${t.status} to ${to}: ${note.trim()}` : `Status changed from ${t.status} to ${to}.`;

      if (to === "ON_HOLD") {
        changes.on_hold_since = now; // the SLA clock stops here
      } else if (t.status === "ON_HOLD" && to === "IN_PROGRESS") {
        // Resuming: push both deadlines back by exactly the time spent on hold.
        const pausedMs = Math.max(0, now.getTime() - (t.on_hold_since?.getTime() ?? now.getTime()));
        changes.on_hold_since = null;
        changes.paused_ms_total = Number(t.paused_ms_total) + pausedMs;
        changes.response_due_at = new Date(t.response_due_at.getTime() + pausedMs);
        changes.resolution_due_at = new Date(t.resolution_due_at.getTime() + pausedMs);
        message = `Work resumed after ${Math.round(pausedMs / 60000)} minute(s) on hold. SLA deadlines moved later by that time.`;
      } else if (to === "RESOLVED") {
        changes.resolved_at = now;
        changes.resolution_notes = note!.trim();
        message = `Resolved: ${note!.trim()}`;
      } else if (to === "CLOSED" || to === "CANCELLED") {
        changes.closed_at = now;
      } else if (t.status === "RESOLVED" && to === "IN_PROGRESS") {
        eventType = "REOPENED"; // the fix did not hold
        changes.resolved_at = null;
        changes.reopen_count = t.reopen_count + 1;
        message = `Reopened: ${note!.trim()}`;
      }

      await trx("work_orders").where({ id }).update(changes);
      await workOrderRepository.addEvent(trx, { workOrderId: id, actorId: actor.id, type: eventType, fromStatus: t.status, toStatus: to, message, at: now });
      return t;
    });
    await notifier.statusChanged(ticket, ticket.status, to, actor.id, note);
    logger.info({ workOrderId: id, to, actorId: actor.id }, "Work order status changed");
    return workOrderService.get(actor, id, now);
  },

  /** Anyone who can see the ticket can discuss it, until it is closed or cancelled. */
  async comment(actor: AuthUser, id: number, message: string, now: Date = new Date()) {
    const ticket = await db.transaction(async (trx) => {
      const t = await lockVisible(trx, id, actor);
      if (!COMMENTABLE.includes(t.status)) throw conflict(`A ${t.status} ticket no longer accepts comments.`);
      await workOrderRepository.addEvent(trx, { workOrderId: id, actorId: actor.id, type: "COMMENT", message, at: now });
      return t;
    });
    await notifier.commented(ticket, actor.id, message);
    return workOrderService.get(actor, id, now);
  },

  /**
   * Re-prioritise a ticket (managers only). Deadlines are recomputed from the ORIGINAL creation time with the new priority's
   * targets, keeping any hold time already accounted for. A response deadline that has already been met is left alone, so
   * raising the priority later cannot retroactively turn a met response into a miss.
   */
  async changePriority(actor: AuthUser, id: number, priority: Priority, now: Date = new Date()) {
    if (actor.role !== "MANAGER" && actor.role !== "ADMIN") throw forbidden("Only managers can change priority.");
    const targets = await slaService.targetsFor(priority);

    const ticket = await db.transaction(async (trx) => {
      const t = await lockVisible(trx, id, actor);
      if (!PRIORITY_CHANGEABLE.includes(t.status)) throw conflict(`The priority of a ${t.status} ticket cannot be changed.`);
      if (t.priority === priority) throw conflict(`The ticket already has priority ${priority}.`);

      const paused = Number(t.paused_ms_total);
      const changes: Record<string, unknown> = {
        priority,
        resolution_due_at: new Date(addMinutes(t.created_at, targets.resolutionMinutes).getTime() + paused),
      };
      if (!t.responded_at) changes.response_due_at = new Date(addMinutes(t.created_at, targets.responseMinutes).getTime() + paused);

      await trx("work_orders").where({ id }).update(changes);
      await workOrderRepository.addEvent(trx, {
        workOrderId: id, actorId: actor.id, type: "PRIORITY_CHANGED",
        message: `Priority changed from ${t.priority} to ${priority}. SLA deadlines were recalculated.`, at: now,
      });
      return t;
    });
    await notifier.priorityChanged(ticket, ticket.priority, priority, actor.id);
    logger.info({ workOrderId: id, priority, actorId: actor.id }, "Work order priority changed");
    return workOrderService.get(actor, id, now);
  },

  /** Ranked technicians for this ticket (best first). Managers only. */
  async suggestions(actor: AuthUser, id: number) {
    if (actor.role !== "MANAGER" && actor.role !== "ADMIN") throw forbidden("Only managers can see assignment suggestions.");
    const ticket = await workOrderRepository.findVisible(id, actor);
    if (!ticket) throw notFound("Work order not found.");
    const ranked = rankTechnicians(ticket.category, await workOrderRepository.technicianLoads(ticket.assignee_id ?? undefined));
    return ranked.map((c) => ({
      rank: c.rank,
      technician: { id: c.id, name: c.name, specialty: c.specialty },
      specialtyMatch: c.specialtyMatch,
      openTickets: c.openTickets,
      workload: c.workload,
    }));
  },

  /** Assign to the best-ranked technician (never the current assignee). */
  async autoAssign(actor: AuthUser, id: number, now: Date = new Date()) {
    if (actor.role !== "MANAGER" && actor.role !== "ADMIN") throw forbidden("Only managers can assign tickets.");
    const ticket = await workOrderRepository.findVisible(id, actor);
    if (!ticket) throw notFound("Work order not found.");
    const [best] = rankTechnicians(ticket.category, await workOrderRepository.technicianLoads(ticket.assignee_id ?? undefined));
    if (!best) throw conflict("There is no other active technician to assign this ticket to.");
    return this.assign(actor, id, best.id, now, `auto-assigned: ${explain(best, ticket.category)}`);
  },
};
