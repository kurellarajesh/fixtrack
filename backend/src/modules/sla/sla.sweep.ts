/**
 * The SLA sweep: finds tickets that have missed a deadline and escalates them, and auto-closes resolved tickets nobody
 * disputed. It is safe to run as often as you like:
 *   - it takes `now` as a parameter, so tests control the clock;
 *   - each action re-checks its condition under a row lock, so it happens once even if two sweeps overlap;
 *   - state lives in the database (escalation_level), so a restart loses nothing.
 */
import { db } from "../../db/knex";
import { logger } from "../../utils/logger";
import { notifier } from "../workOrders/workOrder.notifier";
import { workOrderRepository } from "../workOrders/workOrder.repository";
import type { WorkOrderRow } from "../workOrders/workOrder.types";

export const AUTO_CLOSE_AFTER_MS = 72 * 3600_000;
const BATCH = 500; // bound the work per run; anything left over is picked up by the next run

export interface SweepResult {
  responseEscalations: number;
  resolutionEscalations: number;
  autoClosed: number;
}

type Locked = Pick<WorkOrderRow, "id" | "ticket_number" | "title" | "requester_id" | "assignee_id" | "status" | "escalation_level" | "responded_at" | "response_due_at" | "resolution_due_at" | "resolved_at">;

/** Run `fn` on one ticket inside a transaction with its row locked; `fn` returns what to notify about (or nothing). */
async function withLockedTicket<T>(id: number, fn: (t: Locked, trx: typeof db) => Promise<T | null>): Promise<T | null> {
  return db.transaction(async (trx) => {
    const t = (await trx("work_orders").where({ id }).forUpdate().first()) as Locked | undefined;
    if (!t) return null;
    return fn(t, trx as unknown as typeof db);
  });
}

export async function runSlaSweep(now: Date = new Date()): Promise<SweepResult> {
  const result: SweepResult = { responseEscalations: 0, resolutionEscalations: 0, autoClosed: 0 };

  // 1) Resolution deadline missed (level 2). Done first so a ticket that missed both jumps straight to level 2.
  const overdue = await db("work_orders")
    .whereIn("status", ["SUBMITTED", "ASSIGNED", "IN_PROGRESS"]) // ON_HOLD is excluded: its clock is paused
    .where("escalation_level", "<", 2)
    .where("resolution_due_at", "<", now)
    .orderBy("resolution_due_at")
    .limit(BATCH)
    .pluck("id");
  for (const id of overdue) {
    try {
      const done = await withLockedTicket(id, async (t, trx) => {
        const stillOverdue = ["SUBMITTED", "ASSIGNED", "IN_PROGRESS"].includes(t.status) && t.escalation_level < 2 && t.resolution_due_at.getTime() < now.getTime();
        if (!stillOverdue) return null;
        const noResponse = t.status === "SUBMITTED" && !t.responded_at;
        await trx("work_orders").where({ id }).update({ escalation_level: 2, escalated_at: now });
        await workOrderRepository.addEvent(trx, {
          workOrderId: id, actorId: null, type: "ESCALATED", at: now,
          message: `Escalated to level 2: the resolution deadline passed.${noResponse ? " The ticket was never assigned either." : ""}`,
        });
        return t;
      });
      if (done) {
        result.resolutionEscalations += 1;
        await notifier.escalated(done, 2);
      }
    } catch (err) {
      logger.error({ err, workOrderId: id }, "SLA sweep failed for a ticket (resolution)");
    }
  }

  // 2) Response deadline missed: still unassigned (level 1).
  const unanswered = await db("work_orders")
    .where({ status: "SUBMITTED", escalation_level: 0 })
    .where("response_due_at", "<", now)
    .orderBy("response_due_at")
    .limit(BATCH)
    .pluck("id");
  for (const id of unanswered) {
    try {
      const done = await withLockedTicket(id, async (t, trx) => {
        if (t.status !== "SUBMITTED" || t.escalation_level !== 0 || t.response_due_at.getTime() >= now.getTime()) return null;
        await trx("work_orders").where({ id }).update({ escalation_level: 1, escalated_at: now });
        await workOrderRepository.addEvent(trx, {
          workOrderId: id, actorId: null, type: "ESCALATED", at: now,
          message: "Escalated to level 1: nobody was assigned before the response deadline.",
        });
        return t;
      });
      if (done) {
        result.responseEscalations += 1;
        await notifier.escalated(done, 1);
      }
    } catch (err) {
      logger.error({ err, workOrderId: id }, "SLA sweep failed for a ticket (response)");
    }
  }

  // 3) Resolved and not disputed for 72 hours: close it.
  const cutoff = new Date(now.getTime() - AUTO_CLOSE_AFTER_MS);
  const stale = await db("work_orders").where({ status: "RESOLVED" }).where("resolved_at", "<", cutoff).orderBy("resolved_at").limit(BATCH).pluck("id");
  for (const id of stale) {
    try {
      const done = await withLockedTicket(id, async (t, trx) => {
        if (t.status !== "RESOLVED" || !t.resolved_at || t.resolved_at.getTime() >= cutoff.getTime()) return null;
        await trx("work_orders").where({ id }).update({ status: "CLOSED", closed_at: now });
        await workOrderRepository.addEvent(trx, {
          workOrderId: id, actorId: null, type: "AUTO_CLOSED", fromStatus: "RESOLVED", toStatus: "CLOSED", at: now,
          message: "Closed automatically: the fix was not disputed within 72 hours.",
        });
        return t;
      });
      if (done) {
        result.autoClosed += 1;
        await notifier.autoClosed(done);
      }
    } catch (err) {
      logger.error({ err, workOrderId: id }, "SLA sweep failed for a ticket (auto-close)");
    }
  }

  if (result.responseEscalations + result.resolutionEscalations + result.autoClosed > 0) logger.info(result, "SLA sweep finished");
  return result;
}
