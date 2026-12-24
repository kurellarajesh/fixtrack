import type { Knex } from "knex";

// A migration is a frozen snapshot of history, so it carries its own copy of the values instead of importing application
// code that may change later.
const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
const SEED = {
  CRITICAL: { response: 30, resolution: 4 * 60 },
  HIGH: { response: 2 * 60, resolution: 24 * 60 },
  MEDIUM: { response: 8 * 60, resolution: 3 * 24 * 60 },
  LOW: { response: 24 * 60, resolution: 7 * 24 * 60 },
} as const;

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("sla_policies", (t) => {
    t.increments("id");
    t.enu("priority", [...PRIORITIES]).notNullable().unique();
    t.integer("response_minutes").unsigned().notNullable();
    t.integer("resolution_minutes").unsigned().notNullable();
    t.datetime("updated_at", { precision: 3 }).notNullable().defaultTo(knex.raw("CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)"));
  });
  await knex.raw("ALTER TABLE sla_policies ADD CONSTRAINT sla_resolution_after_response CHECK (resolution_minutes > response_minutes AND response_minutes > 0)");

  // Every installation starts with sensible targets, so tickets can be created straight away.
  await knex("sla_policies").insert(
    PRIORITIES.map((priority) => ({
      priority,
      response_minutes: SEED[priority].response,
      resolution_minutes: SEED[priority].resolution,
    })),
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("sla_policies");
}
