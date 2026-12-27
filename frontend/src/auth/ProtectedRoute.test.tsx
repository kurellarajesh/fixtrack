import { screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { signIn } from "../test/helpers";
import { renderAt } from "../test/utils";
import { ProtectedRoute, RoleRoute } from "./ProtectedRoute";

const tree = (
  <Routes>
    <Route path="/login" element={<p>login page</p>} />
    <Route element={<ProtectedRoute />}>
      <Route path="/secret" element={<p>secret page</p>} />
      <Route element={<RoleRoute roles={["ADMIN", "MANAGER"]} />}>
        <Route path="/admin" element={<p>admin page</p>} />
      </Route>
    </Route>
  </Routes>
);

beforeEach(() => vi.restoreAllMocks());

describe("route guards", () => {
  it("redirects anonymous visitors to the login page", async () => {
    renderAt(tree, { route: "/secret" });
    expect(await screen.findByText("login page")).toBeInTheDocument();
  });

  it("lets signed-in users through", async () => {
    signIn("REQUESTER");
    renderAt(tree, { route: "/secret" });
    expect(await screen.findByText("secret page")).toBeInTheDocument();
  });

  it("blocks a role that is not allowed, and allows the permitted roles", async () => {
    signIn("REQUESTER");
    const first = renderAt(tree, { route: "/admin" });
    expect(await screen.findByText("Not authorized")).toBeInTheDocument();
    expect(screen.queryByText("admin page")).not.toBeInTheDocument();
    first.unmount();

    vi.restoreAllMocks();
    signIn("MANAGER");
    renderAt(tree, { route: "/admin" });
    expect(await screen.findByText("admin page")).toBeInTheDocument();
  });
});
