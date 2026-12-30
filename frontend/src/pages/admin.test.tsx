import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import type { Building, SlaPolicy } from "../api/types";
import { ProtectedRoute, RoleRoute } from "../auth/ProtectedRoute";
import Layout from "../components/Layout";
import { makeUser, page, signIn } from "../test/helpers";
import { apiError, renderAt } from "../test/utils";
import AdminBuildings from "./AdminBuildings";
import AdminUsers from "./AdminUsers";
import SlaPolicies from "./SlaPolicies";

const app = (route: string) =>
  renderAt(
    <Routes>
      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route element={<RoleRoute roles={["ADMIN", "MANAGER"]} />}><Route path="/sla" element={<SlaPolicies />} /></Route>
          <Route element={<RoleRoute roles={["ADMIN"]} />}>
            <Route path="/admin/users" element={<AdminUsers />} />
            <Route path="/admin/buildings" element={<AdminBuildings />} />
          </Route>
        </Route>
      </Route>
    </Routes>,
    { route },
  );

const base = { "/notifications/unread-count": { count: 0 }, "/chat/history": [] };
beforeEach(() => vi.restoreAllMocks());

describe("access to admin pages", () => {
  it("shows admin links only to admins, and the SLA link to managers too", async () => {
    signIn("MANAGER", { ...base, "/sla-policies": [] });
    app("/sla");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(nav).toHaveTextContent("SLA targets");
    expect(nav).not.toHaveTextContent("Users");
    expect(nav).not.toHaveTextContent("Buildings");
  });

  it("blocks other roles if they open an admin URL directly", async () => {
    signIn("TECHNICIAN", base);
    app("/admin/users");
    expect(await screen.findByText("Not authorized")).toBeInTheDocument();
  });
});

describe("users and roles", () => {
  const U = (id: number, over = {}) => makeUser("REQUESTER", { id, email: `user${id}@x.com`, firstName: `User${id}`, ...over });
  const users = [U(1, { role: "ADMIN", email: "admin@x.com" }), U(2), U(3, { role: "TECHNICIAN", specialty: "HVAC" })];

  it("promotes a requester to technician with a specialty", async () => {
    signIn("ADMIN", { ...base, "/users": page(users) }, { id: 1 });
    const patch = vi.spyOn(api, "patch").mockResolvedValue({ data: {} });
    app("/admin/users");
    const save = (await screen.findAllByRole("button", { name: "Save" }))[1]!;
    expect(save).toBeDisabled(); // nothing changed yet
    expect(screen.getByLabelText("Specialty for user2@x.com")).toBeDisabled(); // only technicians have one
    await userEvent.selectOptions(screen.getByLabelText("Role for user2@x.com"), "TECHNICIAN");
    await userEvent.selectOptions(screen.getByLabelText("Specialty for user2@x.com"), "PLUMBING");
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/users/2", { role: "TECHNICIAN", specialty: "PLUMBING", isActive: true }));
    expect(await screen.findByRole("status")).toHaveTextContent("Updated user2@x.com.");
  });

  it("clears the specialty when someone stops being a technician", async () => {
    signIn("ADMIN", { ...base, "/users": page(users) }, { id: 1 });
    const patch = vi.spyOn(api, "patch").mockResolvedValue({ data: {} });
    app("/admin/users");
    await userEvent.selectOptions(await screen.findByLabelText("Role for user3@x.com"), "MANAGER");
    await userEvent.click(screen.getAllByRole("button", { name: "Save" })[2]!);
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/users/3", { role: "MANAGER", specialty: null, isActive: true }));
  });

  it("deactivates an account", async () => {
    signIn("ADMIN", { ...base, "/users": page(users) }, { id: 1 });
    const patch = vi.spyOn(api, "patch").mockResolvedValue({ data: {} });
    app("/admin/users");
    await userEvent.click(await screen.findByLabelText("Active user2@x.com"));
    await userEvent.click(screen.getAllByRole("button", { name: "Save" })[1]!);
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/users/2", { role: "REQUESTER", specialty: null, isActive: false }));
  });

  it("shows the server's protection against self-demotion and reverts the row", async () => {
    signIn("ADMIN", { ...base, "/users": page(users) }, { id: 1 });
    vi.spyOn(api, "patch").mockRejectedValue(apiError(409, { code: "conflict", message: "You cannot remove your own admin access or deactivate yourself." }));
    app("/admin/users");
    await userEvent.selectOptions(await screen.findByLabelText("Role for admin@x.com"), "MANAGER");
    await userEvent.click(screen.getAllByRole("button", { name: "Save" })[0]!);
    expect(await screen.findByRole("alert")).toHaveTextContent("cannot remove your own admin access");
    expect(screen.getByLabelText("Role for admin@x.com")).toHaveValue("ADMIN");
    expect(screen.getByText("(you)")).toBeInTheDocument();
  });

  it("searches and filters by role through the API", async () => {
    const get = signIn("ADMIN", { ...base, "/users": page(users) }, { id: 1 });
    app("/admin/users");
    await screen.findByText("admin@x.com");
    await userEvent.type(screen.getByLabelText("Search users"), "zed");
    await userEvent.selectOptions(screen.getByLabelText("Role filter"), "TECHNICIAN");
    await waitFor(() => expect(get).toHaveBeenCalledWith("/users", { params: { search: "zed", role: "TECHNICIAN", page: 1 } }));
  });
});

describe("buildings", () => {
  const B = (id: number, name: string, isActive = true): Building => ({ id, name, address: `${id} Main Road`, isActive });

  it("lists buildings including inactive ones", async () => {
    const get = signIn("ADMIN", { ...base, "/buildings": [B(1, "Main Tower"), B(2, "Old Wing", false)] });
    app("/admin/buildings");
    expect(await screen.findByText("Old Wing")).toBeInTheDocument();
    expect(screen.getByText("Inactive")).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/buildings", { params: { includeInactive: true } });
  });

  it("adds a building", async () => {
    signIn("ADMIN", { ...base, "/buildings": [] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: {} });
    app("/admin/buildings");
    expect(await screen.findByRole("button", { name: "Add building" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Name"), "East Annex");
    await userEvent.type(screen.getByLabelText("Address"), "14 East Road");
    await userEvent.click(screen.getByRole("button", { name: "Add building" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/buildings", { name: "East Annex", address: "14 East Road" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Added East Annex.");
  });

  it("shows a duplicate-name conflict", async () => {
    signIn("ADMIN", { ...base, "/buildings": [B(1, "Main Tower")] });
    vi.spyOn(api, "post").mockRejectedValue(apiError(409, { code: "conflict", message: 'A building named "Main Tower" already exists.' }));
    app("/admin/buildings");
    await userEvent.type(await screen.findByLabelText("Name"), "Main Tower");
    await userEvent.click(screen.getByRole("button", { name: "Add building" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already exists");
  });

  it("deactivates and reactivates instead of deleting", async () => {
    signIn("ADMIN", { ...base, "/buildings": [B(1, "Main Tower"), B(2, "Old Wing", false)] });
    const patch = vi.spyOn(api, "patch").mockResolvedValue({ data: {} });
    app("/admin/buildings");
    await userEvent.click(await screen.findByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/buildings/1", { isActive: false }));
    await userEvent.click(screen.getByRole("button", { name: "Activate" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/buildings/2", { isActive: true }));
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("edits a building's name and address", async () => {
    signIn("ADMIN", { ...base, "/buildings": [B(1, "Main Tower")] });
    const patch = vi.spyOn(api, "patch").mockResolvedValue({ data: {} });
    app("/admin/buildings");
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const name = screen.getByLabelText("Name of Main Tower");
    await userEvent.clear(name);
    await userEvent.type(name, "Central Tower");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/buildings/1", { name: "Central Tower", address: "1 Main Road" }));
  });
});

describe("SLA targets", () => {
  const POLICIES: SlaPolicy[] = [
    { priority: "CRITICAL", responseMinutes: 30, resolutionMinutes: 240, updatedAt: "2026-01-01T00:00:00Z" },
    { priority: "HIGH", responseMinutes: 120, resolutionMinutes: 1440, updatedAt: "2026-01-01T00:00:00Z" },
  ];

  it("an admin edits targets and sees them in friendly units", async () => {
    signIn("ADMIN", { ...base, "/sla-policies": POLICIES });
    const put = vi.spyOn(api, "put").mockResolvedValue({ data: {} });
    app("/sla");
    const response = await screen.findByLabelText("HIGH response minutes");
    expect(screen.getByText(/2h/)).toBeInTheDocument();
    await userEvent.clear(response);
    await userEvent.type(response, "90");
    await userEvent.click(screen.getAllByRole("button", { name: "Save" })[1]!);
    await waitFor(() => expect(put).toHaveBeenCalledWith("/sla-policies/HIGH", { responseMinutes: 90, resolutionMinutes: 1440 }));
    expect(await screen.findByRole("status")).toHaveTextContent("Saved HIGH targets.");
  });

  it("shows the server's ordering rule and reverts the field", async () => {
    signIn("ADMIN", { ...base, "/sla-policies": POLICIES });
    vi.spyOn(api, "put").mockRejectedValue(apiError(400, { code: "bad_request", message: "HIGH cannot have longer targets than MEDIUM. Urgent tickets must be handled at least as fast." }));
    app("/sla");
    const resolution = await screen.findByLabelText("CRITICAL resolution minutes");
    await userEvent.clear(resolution);
    await userEvent.type(resolution, "99999");
    await userEvent.click(screen.getAllByRole("button", { name: "Save" })[0]!);
    expect(await screen.findByRole("alert")).toHaveTextContent("cannot have longer targets");
    expect(screen.getByLabelText("CRITICAL resolution minutes")).toHaveValue(240);
  });

  it("a manager sees the targets read-only", async () => {
    signIn("MANAGER", { ...base, "/sla-policies": POLICIES });
    app("/sla");
    // Wait for the data-dependent cell first: the intro paragraph renders immediately, before the policies have loaded.
    expect(await screen.findByText("4h")).toBeInTheDocument();
    expect(screen.getByText("Only an administrator can change these.", { exact: false })).toBeInTheDocument();
    expect(screen.queryByLabelText("HIGH response minutes")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });
});
