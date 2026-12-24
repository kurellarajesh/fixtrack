import { db } from "../../db/knex";
import { conflict, notFound } from "../../utils/errors";

interface BuildingRow {
  id: number;
  name: string;
  address: string;
  is_active: number;
  created_at: Date;
}

export interface BuildingDto {
  id: number;
  name: string;
  address: string;
  isActive: boolean;
}

const toDto = (b: BuildingRow): BuildingDto => ({ id: b.id, name: b.name, address: b.address, isActive: Boolean(b.is_active) });
const isDuplicate = (err: unknown) => (err as { code?: string }).code === "ER_DUP_ENTRY";

export const buildingService = {
  async list(includeInactive: boolean): Promise<BuildingDto[]> {
    const rows = await db<BuildingRow>("buildings").modify((q) => {
      if (!includeInactive) q.where({ is_active: 1 });
    }).orderBy("name");
    return rows.map(toDto);
  },

  async create(input: { name: string; address: string }): Promise<BuildingDto> {
    try {
      const [id] = await db("buildings").insert({ name: input.name, address: input.address });
      return toDto((await db<BuildingRow>("buildings").where({ id }).first())!);
    } catch (err) {
      if (isDuplicate(err)) throw conflict(`A building named "${input.name}" already exists.`);
      throw err;
    }
  },

  async update(id: number, input: { name?: string; address?: string; isActive?: boolean }): Promise<BuildingDto> {
    const existing = await db<BuildingRow>("buildings").where({ id }).first();
    if (!existing) throw notFound("Building not found.");
    try {
      await db("buildings").where({ id }).update({
        ...(input.name !== undefined && { name: input.name }),
        ...(input.address !== undefined && { address: input.address }),
        ...(input.isActive !== undefined && { is_active: input.isActive ? 1 : 0 }),
      });
    } catch (err) {
      if (isDuplicate(err)) throw conflict(`A building named "${input.name}" already exists.`);
      throw err;
    }
    return toDto((await db<BuildingRow>("buildings").where({ id }).first())!);
  },
};
