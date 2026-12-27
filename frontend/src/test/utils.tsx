import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../auth/AuthContext";

/** Render a tree inside a router and the auth provider, at a given URL. */
export function renderAt(ui: ReactElement, { route = "/", state }: { route?: string; state?: unknown } = {}) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: route.split("?")[0]!, search: route.includes("?") ? `?${route.split("?")[1]}` : "", state }]}>
      <AuthProvider>{ui}</AuthProvider>
    </MemoryRouter>,
  );
}

/** Build the error object axios would throw for an API error response. */
export const apiError = (status: number, error: { code: string; message: string; details?: unknown }) => ({
  response: { status, data: { error: { details: {}, ...error } } },
});
