import { z } from "zod";

export const createBuildingSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(150),
  address: z.string().trim().max(255).default(""),
});

export const updateBuildingSchema = z
  .object({ name: z.string().trim().min(1).max(150), address: z.string().trim().max(255), isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update.");

export const buildingIdParams = z.object({ id: z.coerce.number().int().positive() });
export const listBuildingsQuery = z.object({ includeInactive: z.enum(["true", "false"]).transform((v) => v === "true").optional() });
