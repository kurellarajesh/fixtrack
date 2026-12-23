import type { Knex } from "knex";

export const ROLES = ["ADMIN", "MANAGER", "TECHNICIAN", "REQUESTER"] as const;
export const CATEGORIES = ["ELECTRICAL", "PLUMBING", "HVAC", "CARPENTRY", "GENERAL"] as const;

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("users", (t) => {
    t.increments("id");
    t.string("email", 254).notNullable().unique();
    t.string("password_hash", 100).notNullable();
    t.string("first_name", 100).notNullable();
    t.string("last_name", 100).notNullable().defaultTo("");
    t.string("phone", 20).notNullable().defaultTo("");
    t.enu("role", [...ROLES]).notNullable().defaultTo("REQUESTER");
    // A technician's specialty is used when suggesting who should take a ticket.
    t.enu("specialty", [...CATEGORIES]).nullable();
    t.boolean("is_active").notNullable().defaultTo(true);
    t.datetime("created_at", { precision: 3 }).notNullable().defaultTo(knex.raw("CURRENT_TIMESTAMP(3)"));
    t.datetime("updated_at", { precision: 3 }).notNullable().defaultTo(knex.raw("CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)"));
    t.index(["role", "is_active"]);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("users");
}
