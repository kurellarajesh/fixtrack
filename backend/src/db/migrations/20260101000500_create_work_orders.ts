import type { Knex } from "knex";

// Enum values are copied here on purpose: a migration is a frozen snapshot and must not import application code.
const CATEGORIES = ["ELECTRICAL", "PLUMBING", "HVAC", "CARPENTRY", "GENERAL"];
const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const STATUSES = ["SUBMITTED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD", "RESOLVED", "CLOSED", "CANCELLED"];
const EVENT_TYPES = ["CREATED", "ASSIGNED", "STATUS_CHANGED", "COMMENT", "PRIORITY_CHANGED", "ESCALATED", "AUTO_CLOSED", "REOPENED"];

const now3 = (knex: Knex) => knex.raw("CURRENT_TIMESTAMP(3)");

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("work_orders", (t) => {
    t.increments("id");
    t.string("ticket_number", 40).notNullable().unique();
    t.string("title", 200).notNullable();
    t.text("description").notNullable();
    t.integer("building_id").unsigned().notNullable().references("id").inTable("buildings").onDelete("RESTRICT");
    t.string("location_detail", 200).notNullable().defaultTo("");
    t.enu("category", CATEGORIES).notNullable();
    t.enu("priority", PRIORITIES).notNullable().defaultTo("MEDIUM");
    t.enu("status", STATUSES).notNullable().defaultTo("SUBMITTED");
    t.integer("requester_id").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
    t.integer("assignee_id").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");

    // SLA clock. Deadlines already include any time the ticket has spent on hold.
    t.datetime("response_due_at", { precision: 3 }).notNullable();
    t.datetime("resolution_due_at", { precision: 3 }).notNullable();
    t.datetime("responded_at", { precision: 3 }).nullable(); // first time the ticket left SUBMITTED
    t.datetime("on_hold_since", { precision: 3 }).nullable(); // set while ON_HOLD (the clock is paused)
    t.bigInteger("paused_ms_total").unsigned().notNullable().defaultTo(0); // sum of completed holds
    t.tinyint("escalation_level").unsigned().notNullable().defaultTo(0); // 0 none, 1 response missed, 2 resolution missed
    t.datetime("escalated_at", { precision: 3 }).nullable();

    t.datetime("resolved_at", { precision: 3 }).nullable();
    t.datetime("closed_at", { precision: 3 }).nullable();
    t.text("resolution_notes").nullable();
    t.smallint("reopen_count").unsigned().notNullable().defaultTo(0);

    t.datetime("created_at", { precision: 3 }).notNullable().defaultTo(now3(knex));
    t.datetime("updated_at", { precision: 3 }).notNullable().defaultTo(knex.raw("CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)"));

    t.index(["status", "created_at"]);
    t.index(["assignee_id", "status"]);
    t.index(["requester_id", "created_at"]);
    t.index(["building_id"]);
    t.index(["status", "resolution_due_at"]); // the SLA sweep looks for overdue open tickets
  });

  // The timeline: comments, assignments, status changes and escalations, oldest first.
  await knex.schema.createTable("work_order_events", (t) => {
    t.increments("id");
    t.integer("work_order_id").unsigned().notNullable().references("id").inTable("work_orders").onDelete("CASCADE");
    t.integer("actor_id").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL"); // null = the system
    t.enu("type", EVENT_TYPES).notNullable();
    t.enu("from_status", STATUSES).nullable();
    t.enu("to_status", STATUSES).nullable();
    t.text("message").notNullable();
    t.datetime("created_at", { precision: 3 }).notNullable().defaultTo(now3(knex));
    t.index(["work_order_id", "created_at"]);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("work_order_events");
  await knex.schema.dropTableIfExists("work_orders");
}
