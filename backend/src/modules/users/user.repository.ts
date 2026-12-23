import type { Knex } from "knex";
import { db } from "../../db/knex";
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
};
