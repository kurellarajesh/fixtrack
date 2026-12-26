import { randomBytes } from "node:crypto";
import { db } from "../../db/knex";
import { badRequest, forbidden, notFound } from "../../utils/errors";
import { logger } from "../../utils/logger";
import { computeDeadlines } from "../sla/sla.calculator";
import type { Priority } from "../sla/sla.defaults";
import { slaService } from "../sla/sla.service";
import type { AuthUser, Category } from "../users/user.types";
import { toEventDto, toWorkOrderDto } from "./workOrder.dto";
import { notifier } from "./workOrder.notifier";
import { workOrderRepository } from "./workOrder.repository";
import type { ListWorkOrdersQuery } from "./workOrder.schemas";

export interface CreateWorkOrderInput {
  title: string;
  description: string;
  buildingId: number;
  locationDetail: string;
  category: Category;
  priority?: Priority;
}

const isTriager = (u: AuthUser) => u.role === "MANAGER" || u.role === "ADMIN";

export const workOrderService = {
  async create(actor: AuthUser, input: CreateWorkOrderInput, now: Date = new Date()) {
    // Priority drives the SLA clock, so letting everyone pick it would make everything CRITICAL. Managers triage.
    if (input.priority && input.priority !== "MEDIUM" && !isTriager(actor)) {
      throw forbidden("Only managers can set a ticket's priority. It starts as MEDIUM and a manager will review it.");
    }
    const priority: Priority = isTriager(actor) ? (input.priority ?? "MEDIUM") : "MEDIUM";

    const building = await db("buildings").where({ id: input.buildingId }).first();
    if (!building) throw badRequest("That building does not exist.", [{ field: "buildingId", message: "That building does not exist." }]);
    if (!building.is_active) throw badRequest("That building is no longer active.", [{ field: "buildingId", message: "That building is no longer active." }]);

    const targets = await slaService.targetsFor(priority);
    const deadlines = computeDeadlines(now, targets);

    const id = await db.transaction(async (trx) => {
      // The real ticket number needs the row id, so insert with a unique placeholder and fix it up in the same transaction.
      const [newId] = await trx("work_orders").insert({
        ticket_number: `pending-${randomBytes(8).toString("hex")}`, // 24 chars, replaced below
        title: input.title,
        description: input.description,
        building_id: input.buildingId,
        location_detail: input.locationDetail,
        category: input.category,
        priority,
        requester_id: actor.id,
        response_due_at: deadlines.responseDueAt,
        resolution_due_at: deadlines.resolutionDueAt,
        created_at: now,
      });
      const ticketNumber = `WO-${now.getUTCFullYear()}-${String(newId).padStart(5, "0")}`;
      await trx("work_orders").where({ id: newId }).update({ ticket_number: ticketNumber });
      await workOrderRepository.addEvent(trx, { workOrderId: newId as number, actorId: actor.id, type: "CREATED", toStatus: "SUBMITTED", message: "Ticket created.", at: now });
      return newId as number;
    });

    logger.info({ workOrderId: id, actorId: actor.id, priority }, "Work order created");
    const created = await this.get(actor, id, now);
    await notifier.newTicket({ id, ticket_number: created.ticketNumber, title: created.title, requester_id: actor.id, assignee_id: null }, priority, actor.id);
    return created;
  },

  async list(actor: AuthUser, query: ListWorkOrdersQuery, now: Date = new Date()) {
    const { items, total } = await workOrderRepository.list(actor, query, now);
    return { items: items.map((r) => toWorkOrderDto(r, now)), page: query.page, pageSize: query.pageSize, total };
  },

  /** One ticket with its timeline. A ticket you may not see is reported as "not found", not "forbidden". */
  async get(actor: AuthUser, id: number, now: Date = new Date()) {
    const row = await workOrderRepository.findVisible(id, actor);
    if (!row) throw notFound("Work order not found.");
    const events = await workOrderRepository.events(id);
    return { ...toWorkOrderDto(row, now), events: events.map(toEventDto) };
  },
};
