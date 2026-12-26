import type { Knex } from "knex";

const TYPES = ["NEW_TICKET", "ASSIGNED", "STATUS", "COMMENT", "PRIORITY", "ESCALATION", "AUTO_CLOSED"];

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("notifications", (t) => {
    t.increments("id");
    t.integer("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
    t.integer("work_order_id").unsigned().nullable().references("id").inTable("work_orders").onDelete("CASCADE");
    t.enu("type", TYPES).notNullable();
    t.string("message", 400).notNullable();
    t.boolean("is_read").notNullable().defaultTo(false);
    t.datetime("created_at", { precision: 3 }).notNullable().defaultTo(knex.raw("CURRENT_TIMESTAMP(3)"));
    t.index(["user_id", "is_read", "created_at"]);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("notifications");
}
