import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  // Refresh tokens are random strings; only their SHA-256 hash is stored, so a database leak does not leak sessions.
  await knex.schema.createTable("refresh_tokens", (t) => {
    t.increments("id");
    t.integer("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
    t.specificType("token_hash", "char(64)").notNullable().unique();
    t.datetime("expires_at", { precision: 3 }).notNullable();
    t.datetime("revoked_at", { precision: 3 }).nullable();
    t.integer("replaced_by_id").unsigned().nullable(); // set when the token is rotated
    t.datetime("created_at", { precision: 3 }).notNullable().defaultTo(knex.raw("CURRENT_TIMESTAMP(3)"));
    t.index(["user_id", "revoked_at"]);
  });

  await knex.schema.createTable("password_resets", (t) => {
    t.increments("id");
    t.integer("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
    t.specificType("token_hash", "char(64)").notNullable().unique();
    t.datetime("expires_at", { precision: 3 }).notNullable();
    t.datetime("used_at", { precision: 3 }).nullable();
    t.datetime("created_at", { precision: 3 }).notNullable().defaultTo(knex.raw("CURRENT_TIMESTAMP(3)"));
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("password_resets");
  await knex.schema.dropTableIfExists("refresh_tokens");
}
