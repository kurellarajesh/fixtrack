import { db } from "../src/db/knex";

/** Empty every application table (keeps the migration bookkeeping tables). */
export async function resetDb(): Promise<void> {
  const rows = (await db.raw("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'"))[0] as Record<string, string>[];
  const tables = rows.map((r) => Object.values(r)[0] as string).filter((t) => !t.startsWith("knex_migrations"));
  await db.raw("SET FOREIGN_KEY_CHECKS = 0");
  for (const t of tables) await db.raw("TRUNCATE TABLE ??", [t]);
  await db.raw("SET FOREIGN_KEY_CHECKS = 1");
}
