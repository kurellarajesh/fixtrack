import { z } from "zod";
import { paginationQuery } from "../../utils/pagination";
import { PRIORITIES } from "../sla/sla.defaults";
import { CATEGORIES } from "../users/user.types";
import { STATUSES } from "./workOrder.types";

export const createWorkOrderSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters.").max(200),
  description: z.string().trim().min(5, "Please describe the problem.").max(5000),
  buildingId: z.number().int().positive(),
  locationDetail: z.string().trim().max(200).default(""),
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES).optional(),
});

const bool = z.enum(["true", "false"]).transform((v) => v === "true");

export const listWorkOrdersQuery = paginationQuery.extend({
  status: z.enum(STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  category: z.enum(CATEGORIES).optional(),
  buildingId: z.coerce.number().int().positive().optional(),
  assigneeId: z.coerce.number().int().positive().optional(),
  requesterId: z.coerce.number().int().positive().optional(),
  search: z.string().trim().max(100).optional(),
  mine: bool.optional(), // tickets I requested or that are assigned to me
  overdue: bool.optional(), // open tickets past their resolution deadline
  sort: z.enum(["newest", "oldest", "dueSoonest"]).default("newest"),
});
export type ListWorkOrdersQuery = z.infer<typeof listWorkOrdersQuery>;

export const workOrderIdParams = z.object({ id: z.coerce.number().int().positive() });

export const assignSchema = z.object({ assigneeId: z.number().int().positive() });
export const transitionSchema = z.object({ to: z.enum(STATUSES), note: z.string().trim().max(2000).optional() });
export const commentSchema = z.object({ message: z.string().trim().min(1, "Write something first.").max(2000) });
export const prioritySchema = z.object({ priority: z.enum(PRIORITIES) });
