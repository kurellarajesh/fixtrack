// Runs once before all test files: make sure the test database has the latest schema.
// Import order matters: ./setup must run first because the app reads its configuration when it is imported.
import "./setup";
import { closeDb } from "../src/db/knex";
import { migrateLatest } from "../src/db/migrate";

export default async function setup() {
  await migrateLatest();
  await closeDb();
}
