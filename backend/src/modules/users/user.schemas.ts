import { z } from "zod";
import { paginationQuery } from "../../utils/pagination";
import { CATEGORIES, ROLES } from "./user.types";

export const updateProfileSchema = z
  .object({
    firstName: z.string().trim().min(1, "First name is required.").max(100),
    lastName: z.string().trim().max(100),
    phone: z.string().trim().max(20),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update.");

export const listUsersQuery = paginationQuery.extend({
  search: z.string().trim().max(100).optional(),
  role: z.enum(ROLES).optional(),
  isActive: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
});
export type ListUsersQuery = z.infer<typeof listUsersQuery>;

export const userIdParams = z.object({ id: z.coerce.number().int().positive() });

export const adminUpdateUserSchema = z
  .object({
    role: z.enum(ROLES),
    specialty: z.enum(CATEGORIES).nullable(),
    isActive: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update.");
