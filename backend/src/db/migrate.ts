import path from "node:path";
import type { Knex } from "knex";
import { closeDb, db } from "./knex";

/** Migration files are .ts under tsx/vitest and .js once compiled, so load whichever extension we are running as. */
export const migrationConfig = (): Knex.MigratorConfig => ({
  directory: path.join(__dirname, "migrations"),
  loadExtensions: [path.extname(__filename)],
  tableName: "knex_migrations",
});

export async function migrateLatest(knex: Knex = db) {
  const [batch, applied] = await knex.migrate.latest(migrationConfig());
  return { batch, applied: applied as string[] };
}

export async function migrateRollback(knex: Knex = db, all = false) {
  const [batch, rolledBack] = await knex.migrate.rollback(migrationConfig(), all);
  return { batch, rolledBack: rolledBack as string[] };
}

export async function migrateStatus(knex: Knex = db) {
  const [completed, pending] = await knex.migrate.list(migrationConfig());
  return {
    completed: (completed as { name: string }[]).map((m) => m.name),
    pending: (pending as { file: string }[]).map((m) => m.file),
  };
}

async function main() {
  const command = process.argv[2] ?? "latest";
  if (command === "latest") {
    const { applied } = await migrateLatest();
    console.log(applied.length ? `Applied:\n  ${applied.join("\n  ")}` : "Already up to date.");
  } else if (command === "rollback") {
    const { rolledBack } = await migrateRollback(db, process.argv[3] === "--all");
    console.log(rolledBack.length ? `Rolled back:\n  ${rolledBack.join("\n  ")}` : "Nothing to roll back.");
  } else if (command === "status") {
    const { completed, pending } = await migrateStatus();
    console.log(`Completed (${completed.length}):\n  ${completed.join("\n  ") || "-"}\nPending (${pending.length}):\n  ${pending.join("\n  ") || "-"}`);
  } else {
    console.error("Usage: migrate [latest|rollback [--all]|status]");
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}
