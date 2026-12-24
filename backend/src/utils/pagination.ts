import { z } from "zod";

/** Query-string schema shared by every list endpoint: ?page=1&pageSize=20 */
export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export const toPage = <T>(items: T[], total: number, page: number, pageSize: number): Page<T> => ({ items, page, pageSize, total });
export const offsetOf = (page: number, pageSize: number) => (page - 1) * pageSize;
