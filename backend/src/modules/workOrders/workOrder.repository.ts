import type { Knex } from "knex";
import { db } from "../../db/knex";
import { offsetOf } from "../../utils/pagination";
import type { AuthUser, Category } from "../users/user.types";
import type { Candidate } from "./assignment";
import type { ListWorkOrdersQuery } from "./workOrder.schemas";
import { OPEN_STATUSES, type EventRow, type EventType, type Status, type WorkOrderRow } from "./workOrder.types";

type Db = Knex | Knex.Transaction;

/** SELECT with the building, requester and assignee names joined in, so one query is enough for a list. */
const base = (trx: Db = db) =>
  trx("work_orders as w")
    .join("buildings as b", "b.id", "w.building_id")
    .join("users as r", "r.id", "w.requester_id")
    .leftJoin("users as a", "a.id", "w.assignee_id")
    .select(
      "w.*",
      "b.name as building_name",
      trx.raw("CONCAT(r.first_name, ' ', r.last_name) as requester_name"),
      trx.raw("CONCAT(a.first_name, ' ', a.last_name) as assignee_name"),
    );

/**
 * Who may see which tickets. Managers and admins see everything; technicians see what is assigned to them (plus what they
 * reported themselves); requesters see only their own.
 */
export const visibleTo = (user: AuthUser) => (q: Knex.QueryBuilder) => {
  if (user.role === "ADMIN" || user.role === "MANAGER") return;
  if (user.role === "TECHNICIAN") q.where((w) => w.where("w.assignee_id", user.id).orWhere("w.requester_id", user.id));
  else q.where("w.requester_id", user.id);
};

export const workOrderRepository = {
  async findById(id: number, trx: Db = db): Promise<WorkOrderRow | undefined> {
    return (await base(trx).where("w.id", id).first()) as WorkOrderRow | undefined;
  },

  /** Like findById, but returns nothing if this user is not allowed to see the ticket. */
  async findVisible(id: number, user: AuthUser): Promise<WorkOrderRow | undefined> {
    return (await base().where("w.id", id).modify(visibleTo(user)).first()) as WorkOrderRow | undefined;
  },

  async list(user: AuthUser, f: ListWorkOrdersQuery, now: Date): Promise<{ items: WorkOrderRow[]; total: number }> {
    const filtered = base().modify(visibleTo(user)).modify((q) => {
      if (f.status) q.where("w.status", f.status);
      if (f.priority) q.where("w.priority", f.priority);
      if (f.category) q.where("w.category", f.category);
      if (f.buildingId) q.where("w.building_id", f.buildingId);
      if (f.assigneeId) q.where("w.assignee_id", f.assigneeId);
      if (f.requesterId) q.where("w.requester_id", f.requesterId);
      if (f.mine) q.where((w) => w.where("w.assignee_id", user.id).orWhere("w.requester_id", user.id));
      if (f.overdue) q.whereIn("w.status", ["SUBMITTED", "ASSIGNED", "IN_PROGRESS"]).where("w.resolution_due_at", "<", now);
      if (f.search) {
        const like = `%${f.search}%`;
        q.where((w) => w.whereILike("w.title", like).orWhereILike("w.ticket_number", like));
      }
    });

    const total = Number(((await filtered.clone().clearSelect().count({ n: "*" }).first()) as { n: number } | undefined)?.n ?? 0);
    const order = {
      newest: ["w.created_at", "desc"],
      oldest: ["w.created_at", "asc"],
      dueSoonest: ["w.resolution_due_at", "asc"],
    }[f.sort] as [string, "asc" | "desc"];
    const items = (await filtered.clone().orderBy(order[0], order[1]).orderBy("w.id", "desc").limit(f.pageSize).offset(offsetOf(f.page, f.pageSize))) as WorkOrderRow[];
    return { items, total };
  },

  async events(workOrderId: number, trx: Db = db): Promise<EventRow[]> {
    return (await trx("work_order_events as e")
      .leftJoin("users as u", "u.id", "e.actor_id")
      .where("e.work_order_id", workOrderId)
      .select("e.*", trx.raw("CONCAT(u.first_name, ' ', u.last_name) as actor_name"))
      .orderBy("e.created_at", "asc")
      .orderBy("e.id", "asc")) as EventRow[];
  },

  async addEvent(
    trx: Db,
    e: { workOrderId: number; actorId: number | null; type: EventType; fromStatus?: Status | null; toStatus?: Status | null; message: string; at?: Date },
  ): Promise<void> {
    await trx("work_order_events").insert({
      work_order_id: e.workOrderId,
      actor_id: e.actorId,
      type: e.type,
      from_status: e.fromStatus ?? null,
      to_status: e.toStatus ?? null,
      message: e.message,
      created_at: e.at ?? new Date(),
    });
  },

  /** Active technicians with how much open work each one currently has (assigned, in progress or on hold). */
  async technicianLoads(excludeId?: number): Promise<Candidate[]> {
    const rows = await db("users as u")
      .leftJoin("work_orders as w", function () {
        this.on("w.assignee_id", "u.id").andOnIn("w.status", ["ASSIGNED", "IN_PROGRESS", "ON_HOLD"]);
      })
      .where({ "u.role": "TECHNICIAN", "u.is_active": 1 })
      .modify((q) => {
        if (excludeId) q.whereNot("u.id", excludeId);
      })
      .groupBy("u.id", "u.first_name", "u.last_name", "u.specialty")
      .select(
        "u.id",
        "u.first_name",
        "u.last_name",
        "u.specialty",
        db.raw("COUNT(w.id) as open_tickets"),
        db.raw("COALESCE(SUM(CASE w.priority WHEN 'CRITICAL' THEN 4 WHEN 'HIGH' THEN 3 WHEN 'MEDIUM' THEN 2 WHEN 'LOW' THEN 1 ELSE 0 END), 0) as workload"),
      );
    return rows.map((r: Record<string, unknown>) => ({
      id: r.id as number,
      name: `${r.first_name} ${r.last_name}`.trim(),
      specialty: r.specialty as Category | null,
      openTickets: Number(r.open_tickets),
      workload: Number(r.workload),
    }));
  },
};

export { OPEN_STATUSES };
