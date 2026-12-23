import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, createKnex, db } from "../src/db/knex";
import { migrateLatest, migrateRollback, migrateStatus } from "../src/db/migrate";
import { resetDb } from "./helpers";

const user = (over: Record<string, unknown> = {}) => ({ email: "a@example.com", password_hash: "x", first_name: "A", ...over });

beforeEach(resetDb);
afterAll(closeDb);

describe("schema", () => {
  it("has every migration applied", async () => {
    const { pending, completed } = await migrateStatus();
    expect(pending).toEqual([]);
    expect(completed.length).toBeGreaterThanOrEqual(2);
  });

  it("applies sensible defaults", async () => {
    const [id] = await db("users").insert(user());
    const row = await db("users").where({ id }).first();
    expect(row).toMatchObject({ role: "REQUESTER", is_active: 1, last_name: "", specialty: null });
  });

  it("enforces unique emails", async () => {
    await db("users").insert(user());
    await expect(db("users").insert(user())).rejects.toThrow(/Duplicate entry/);
  });

  it("rejects an invalid role", async () => {
    await expect(db("users").insert(user({ role: "SUPERUSER" }))).rejects.toThrow();
  });

  it("deleting a user cascades to their tokens", async () => {
    const [uid] = await db("users").insert(user());
    await db("refresh_tokens").insert({ user_id: uid, token_hash: "a".repeat(64), expires_at: new Date(Date.now() + 1000) });
    await db("password_resets").insert({ user_id: uid, token_hash: "b".repeat(64), expires_at: new Date(Date.now() + 1000) });
    await db("users").where({ id: uid }).delete();
    expect(await db("refresh_tokens")).toHaveLength(0);
    expect(await db("password_resets")).toHaveLength(0);
  });

  it("refuses a token for a user that does not exist (foreign key)", async () => {
    await expect(db("refresh_tokens").insert({ user_id: 999, token_hash: "c".repeat(64), expires_at: new Date() })).rejects.toThrow();
  });

  it("stores timestamps in UTC", async () => {
    const [id] = await db("users").insert(user());
    const row = await db("users").where({ id }).first();
    expect(Math.abs(new Date(row.created_at).getTime() - Date.now())).toBeLessThan(5000);
  });

  it("updates updated_at automatically", async () => {
    const [id] = await db("users").insert(user());
    const before = (await db("users").where({ id }).first()).updated_at as Date;
    await new Promise((r) => setTimeout(r, 20));
    await db("users").where({ id }).update({ first_name: "B" });
    expect(((await db("users").where({ id }).first()).updated_at as Date).getTime()).toBeGreaterThan(before.getTime());
  });
});

describe("migrations are reversible", () => {
  it("rolls every migration back and forward again on a scratch database", async () => {
    await db.raw("CREATE DATABASE IF NOT EXISTS fixtrack_scratch CHARACTER SET utf8mb4");
    const scratch = createKnex("fixtrack_scratch");
    try {
      await migrateLatest(scratch);
      expect(await scratch.schema.hasTable("users")).toBe(true);
      await migrateRollback(scratch, true);
      expect(await scratch.schema.hasTable("users")).toBe(false);
      expect(await scratch.schema.hasTable("refresh_tokens")).toBe(false);
      await migrateLatest(scratch);
      expect(await scratch.schema.hasTable("password_resets")).toBe(true);
    } finally {
      await scratch.destroy();
      await db.raw("DROP DATABASE IF EXISTS fixtrack_scratch");
    }
  });
});
