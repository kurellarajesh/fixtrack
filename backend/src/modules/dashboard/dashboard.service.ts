import { db } from "../../db/knex";
import { PRIORITIES } from "../sla/sla.defaults";
import type { AuthUser } from "../users/user.types";
import { visibleTo, workOrderRepository } from "../workOrders/workOrder.repository";
import { STATUSES } from "../workOrders/workOrder.types";

const DAY = 24 * 3600_000;
const OPEN = ["SUBMITTED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD"];
const ACTIVE_CLOCK = ["SUBMITTED", "ASSIGNED", "IN_PROGRESS"]; // ON_HOLD has a paused clock, so it can never be "overdue"

const zeroFilled = <K extends string>(keys: readonly K[], rows: { key: K; n: number }[]) =>
  Object.fromEntries(keys.map((k) => [k, rows.find((r) => r.key === k)?.n ?? 0])) as Record<K, number>;

/**
 * Numbers for the dashboard. Everything is computed from the tickets the person is allowed to see, so a requester's
 * dashboard describes their own tickets and a manager's describes the whole facility.
 */
export const dashboardService = {
  async summary(user: AuthUser, now: Date = new Date()) {
    const scoped = () => db("work_orders as w").modify(visibleTo(user));
    const isManager = user.role === "MANAGER" || user.role === "ADMIN";

    const count = async (q: ReturnType<typeof scoped>) => Number(((await q.count({ n: "*" }).first()) as { n: number } | undefined)?.n ?? 0);

    const byStatusRows = (await scoped().groupBy("w.status").select("w.status as key").count({ n: "*" })) as unknown as { key: (typeof STATUSES)[number]; n: number }[];
    const byPriorityRows = (await scoped().whereIn("w.status", OPEN).groupBy("w.priority").select("w.priority as key").count({ n: "*" })) as unknown as { key: (typeof PRIORITIES)[number]; n: number }[];

    const since = new Date(now.getTime() - 30 * DAY);
    const finished = () => scoped().whereIn("w.status", ["RESOLVED", "CLOSED"]).whereNotNull("w.resolved_at").where("w.resolved_at", ">=", since);
    const resolvedCount = await count(finished());
    const metCount = await count(finished().whereRaw("w.resolved_at <= w.resolution_due_at"));
    const avg = (await finished().avg({ seconds: db.raw("TIMESTAMPDIFF(SECOND, w.created_at, w.resolved_at) - w.paused_ms_total / 1000") }).first()) as { seconds: number | null } | undefined;

    // Tickets created per day for the last 7 days, oldest first, with zeros for quiet days.
    const weekStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6));
    const perDayRows = (await scoped().where("w.created_at", ">=", weekStart).groupByRaw("DATE_FORMAT(w.created_at, '%Y-%m-%d')").select(db.raw("DATE_FORMAT(w.created_at, '%Y-%m-%d') as day")).count({ n: "*" })) as unknown as { day: string; n: number }[];
    const createdPerDay = Array.from({ length: 7 }, (_, i) => {
      const day = new Date(weekStart.getTime() + i * DAY).toISOString().slice(0, 10);
      return { date: day, count: Number(perDayRows.find((r) => r.day === day)?.n ?? 0) };
    });

    let topBuildings: { name: string; openTickets: number }[] = [];
    let technicianWorkload: { technician: { id: number; name: string }; openTickets: number; workload: number }[] = [];
    if (isManager) {
      const rows = (await db("work_orders as w").join("buildings as b", "b.id", "w.building_id").whereIn("w.status", OPEN).groupBy("b.id", "b.name").orderBy("n", "desc").orderBy("b.name").limit(5).select("b.name").count({ n: "*" })) as unknown as { name: string; n: number }[];
      topBuildings = rows.map((r) => ({ name: r.name, openTickets: Number(r.n) }));
      technicianWorkload = (await workOrderRepository.technicianLoads())
        .sort((a, b) => b.workload - a.workload || a.id - b.id)
        .map((c) => ({ technician: { id: c.id, name: c.name }, openTickets: c.openTickets, workload: c.workload }));
    }

    const byStatus = zeroFilled(STATUSES, byStatusRows.map((r) => ({ key: r.key, n: Number(r.n) })));
    return {
      scope: isManager ? "ALL" : "MINE",
      totals: {
        open: OPEN.reduce((sum, s) => sum + byStatus[s as (typeof STATUSES)[number]], 0),
        unassigned: byStatus.SUBMITTED,
        overdue: await count(scoped().whereIn("w.status", ACTIVE_CLOCK).where("w.resolution_due_at", "<", now)),
        escalated: await count(scoped().whereIn("w.status", OPEN).where("w.escalation_level", ">", 0)),
        awaitingConfirmation: byStatus.RESOLVED,
      },
      byStatus,
      byPriority: zeroFilled(PRIORITIES, byPriorityRows.map((r) => ({ key: r.key, n: Number(r.n) }))),
      sla: {
        resolvedLast30Days: resolvedCount,
        // Share of tickets finished within their resolution deadline. Null when nothing was finished (avoid "0%" for "no data").
        compliancePercent: resolvedCount === 0 ? null : Math.round((metCount / resolvedCount) * 1000) / 10,
        avgResolutionHours: avg?.seconds == null ? null : Math.round((Number(avg.seconds) / 3600) * 10) / 10,
      },
      createdPerDay,
      topBuildings,
      technicianWorkload,
    };
  },
};
