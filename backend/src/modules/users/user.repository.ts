import type { Knex } from "knex";
import { db } from "../../db/knex";
import { offsetOf } from "../../utils/pagination";
import type { Category, Role, UserRow } from "./user.types";

export interface NewUser {
  email: string;
  passwordHash: string;
  firstName: string;
  lastName?: string;
  phone?: string;
  role?: Role;
  specialty?: Category | null;
}

export const userRepository = {
  async findById(id: number, trx: Knex | Knex.Transaction = db): Promise<UserRow | undefined> {
    return trx<UserRow>("users").where({ id }).first();
  },

  async findByEmail(email: string): Promise<UserRow | undefined> {
    return db<UserRow>("users").where({ email: email.toLowerCase() }).first();
  },

  async create(data: NewUser): Promise<UserRow> {
    const [id] = await db("users").insert({
      email: data.email.toLowerCase(),
      password_hash: data.passwordHash,
      first_name: data.firstName,
      last_name: data.lastName ?? "",
      phone: data.phone ?? "",
      role: data.role ?? "REQUESTER",
      specialty: data.specialty ?? null,
    });
    return (await this.findById(id as number))!;
  },

  async setPassword(id: number, passwordHash: string, trx: Knex | Knex.Transaction = db): Promise<void> {
    await trx("users").where({ id }).update({ password_hash: passwordHash });
  },

  async list(filters: { search?: string; role?: Role; isActive?: boolean; page: number; pageSize: number }) {
    const base = db<UserRow>("users").modify((q) => {
      if (filters.role) q.where({ role: filters.role });
      if (filters.isActive !== undefined) q.where({ is_active: filters.isActive ? 1 : 0 });
      if (filters.search) {
        const like = `%${filters.search}%`;
        // whereILike: plain whereLike is case-sensitive on MySQL, so "zel" would miss "Zelda".
        q.where((w) => w.whereILike("email", like).orWhereILike("first_name", like).orWhereILike("last_name", like));
      }
    });
    const counted = (await base.clone().count({ total: "*" }).first()) as { total: number } | undefined;
    const items = await base.clone().orderBy("id").limit(filters.pageSize).offset(offsetOf(filters.page, filters.pageSize));
    return { items, total: Number(counted?.total ?? 0) };
  },

  async update(id: number, fields: Partial<Pick<UserRow, "first_name" | "last_name" | "phone" | "role" | "specialty" | "is_active">>): Promise<UserRow> {
    await db("users").where({ id }).update(fields);
    return (await this.findById(id))!;
  },

  async countActiveAdmins(): Promise<number> {
    const counted = (await db("users").where({ role: "ADMIN", is_active: 1 }).count({ n: "*" }).first()) as { n: number } | undefined;
    return Number(counted?.n ?? 0);
  },
};
