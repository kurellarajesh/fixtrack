import { db } from "../../db/knex";
import { badRequest, notFound } from "../../utils/errors";
import { logger } from "../../utils/logger";
import { PRIORITIES, type Priority } from "./sla.defaults";
import type { SlaTargets } from "./sla.calculator";

interface PolicyRow {
  priority: Priority;
  response_minutes: number;
  resolution_minutes: number;
  updated_at: Date;
}

export interface SlaPolicyDto extends SlaTargets {
  priority: Priority;
  updatedAt: string;
}

const toDto = (r: PolicyRow): SlaPolicyDto => ({
  priority: r.priority,
  responseMinutes: r.response_minutes,
  resolutionMinutes: r.resolution_minutes,
  updatedAt: r.updated_at.toISOString(),
});

export const slaService = {
  /** All policies, most urgent first. */
  async list(): Promise<SlaPolicyDto[]> {
    const rows = await db<PolicyRow>("sla_policies");
    return PRIORITIES.map((p) => rows.find((r) => r.priority === p)).filter((r): r is PolicyRow => Boolean(r)).reverse().map(toDto);
  },

  async targetsFor(priority: Priority): Promise<SlaTargets> {
    const row = await db<PolicyRow>("sla_policies").where({ priority }).first();
    if (!row) throw notFound(`No SLA policy exists for priority ${priority}.`);
    return { responseMinutes: row.response_minutes, resolutionMinutes: row.resolution_minutes };
  },

  /**
   * Change one priority's targets. More urgent priorities must never be given LONGER targets than less urgent ones
   * (a CRITICAL ticket cannot be allowed more time than a LOW one), so the whole set is re-checked.
   */
  async update(priority: Priority, targets: SlaTargets): Promise<SlaPolicyDto> {
    const current = await this.list();
    if (!current.some((p) => p.priority === priority)) throw notFound(`No SLA policy exists for priority ${priority}.`);

    const next = current.map((p) => (p.priority === priority ? { ...p, ...targets } : p)); // most urgent first
    for (let i = 1; i < next.length; i++) {
      const urgent = next[i - 1]!;
      const calmer = next[i]!;
      if (urgent.responseMinutes > calmer.responseMinutes || urgent.resolutionMinutes > calmer.resolutionMinutes) {
        throw badRequest(`${urgent.priority} cannot have longer targets than ${calmer.priority}. Urgent tickets must be handled at least as fast.`);
      }
    }

    await db("sla_policies").where({ priority }).update({ response_minutes: targets.responseMinutes, resolution_minutes: targets.resolutionMinutes });
    logger.info({ priority, ...targets }, "SLA policy updated");
    return (await this.list()).find((p) => p.priority === priority)!;
  },
};
