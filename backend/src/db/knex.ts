import knexLib, { type Knex } from "knex";
import { env } from "../config/env";

/** Builds a Knex instance. `database` can be overridden (used by tests that need a scratch database). */
export function createKnex(database: string = env.DB_NAME): Knex {
  return knexLib({
    client: "mysql2",
    connection: {
      host: env.DB_HOST,
      port: env.DB_PORT,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      database,
      charset: "utf8mb4",
      timezone: "Z", // read and write dates as UTC
      decimalNumbers: true, // DECIMAL columns come back as numbers, not strings
      allowPublicKeyRetrieval: env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL,
      ssl: env.DB_SSL ? { rejectUnauthorized: true } : undefined,
    } as Knex.MySqlConnectionConfig,
    pool: {
      min: 0,
      max: 10,
      // Make CURRENT_TIMESTAMP defaults UTC regardless of the server's own time zone.
      afterCreate: (conn: { query: (sql: string, cb: (err: Error | null) => void) => void }, done: (err: Error | null, conn: unknown) => void) => {
        conn.query("SET time_zone = '+00:00'", (err) => done(err, conn));
      },
    },
  });
}

/** The shared connection pool used by the application. */
export const db: Knex = createKnex();

export async function closeDb(): Promise<void> {
  await db.destroy();
}
