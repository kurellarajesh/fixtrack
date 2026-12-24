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
