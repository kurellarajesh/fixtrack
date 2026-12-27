import { vi } from "vitest";
import { api, tokenStore } from "../api/client";
import type { Page, Role, User } from "../api/types";

export const makeUser = (role: Role, over: Partial<User> = {}): User => ({
  id: 1, email: `${role.toLowerCase()}@x.com`, firstName: "Test", lastName: "User", phone: "", role, specialty: null, isActive: true, createdAt: "2026-01-01T00:00:00Z", ...over,
});

/** Pretend to be signed in as a role. `routes` maps GET urls to response data (or a function of the request config). */
export function signIn(role: Role, routes: Record<string, unknown> = {}, userOver: Partial<User> = {}) {
  tokenStore.set({ accessToken: "A", refreshToken: "R" });
  const user = makeUser(role, userOver);
  return vi.spyOn(api, "get").mockImplementation(async (url: string, config?: unknown) => {
    if (url === "/auth/me") return { data: user };
    if (!(url in routes)) throw new Error(`Unmocked GET ${url}`);
    const handler = routes[url];
    return { data: typeof handler === "function" ? (handler as (c: unknown) => unknown)(config) : handler };
  });
}

export const page = <T,>(items: T[]): Page<T> => ({ items, page: 1, pageSize: 20, total: items.length });
