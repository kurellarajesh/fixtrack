import { db } from "../src/db/knex";
import { DEFAULT_SLA, PRIORITIES } from "../src/modules/sla/sla.defaults";

/** Empty every application table (keeps the migration bookkeeping tables). */
export async function resetDb(): Promise<void> {
  const rows = (await db.raw("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'"))[0] as Record<string, string>[];
  const tables = rows.map((r) => Object.values(r)[0] as string).filter((t) => !t.startsWith("knex_migrations"));
  await db.raw("SET FOREIGN_KEY_CHECKS = 0");
  for (const t of tables) await db.raw("TRUNCATE TABLE ??", [t]);
  await db.raw("SET FOREIGN_KEY_CHECKS = 1");
  // Truncating wipes the default SLA targets that the migration seeds, so put them back.
  await db("sla_policies").insert(
    PRIORITIES.map((priority) => ({ priority, response_minutes: DEFAULT_SLA[priority].responseMinutes, resolution_minutes: DEFAULT_SLA[priority].resolutionMinutes })),
  );
}

import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

let counter = 0;

/** Insert a user directly (fast) and return it together with a ready-to-use access token. */
export async function makeUser(role: "ADMIN" | "MANAGER" | "TECHNICIAN" | "REQUESTER" = "REQUESTER", over: Record<string, unknown> = {}) {
  counter += 1;
  const email = `${role.toLowerCase()}${counter}@example.com`;
  const [id] = await db("users").insert({
    email,
    password_hash: bcrypt.hashSync("Str0ng-Pass!42", 4),
    first_name: role[0] + role.slice(1).toLowerCase(),
    last_name: `User${counter}`,
    role,
    ...over,
  });
  const token = jwt.sign({ role }, process.env.JWT_SECRET!, { subject: String(id), expiresIn: 900 });
  return { id: id as number, email, token, auth: { Authorization: `Bearer ${token}` } as Record<string, string> };
}

/** Create a building directly in the database. */
export async function makeBuilding(name = "Block A", isActive = true): Promise<number> {
  const [id] = await db("buildings").insert({ name: `${name}-${Math.random().toString(36).slice(2, 7)}`, is_active: isActive ? 1 : 0 });
  return id as number;
}

/** Create a work order directly in the database (bypassing the API) with sensible defaults; override any column. */
export async function makeWorkOrder(requesterId: number, buildingId: number, over: Record<string, unknown> = {}): Promise<number> {
  const created = (over.created_at as Date | undefined) ?? new Date();
  const [id] = await db("work_orders").insert({
    ticket_number: `T-${Math.random().toString(36).slice(2, 10)}`,
    title: "Leaking tap",
    description: "Water drips constantly",
    building_id: buildingId,
    category: "PLUMBING",
    priority: "MEDIUM",
    status: "SUBMITTED",
    requester_id: requesterId,
    response_due_at: new Date(created.getTime() + 8 * 3600_000),
    resolution_due_at: new Date(created.getTime() + 72 * 3600_000),
    created_at: created,
    ...over,
  });
  return id as number;
}
