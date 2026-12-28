import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, tokenStore } from "../api/client";
import type { DashboardSummary } from "../api/types";
import { ProtectedRoute } from "../auth/ProtectedRoute";
import Layout, { ShellRoute } from "../components/Layout";
import { signIn } from "../test/helpers";
import { apiError, renderAt } from "../test/utils";
import About from "./About";
import Dashboard from "./Dashboard";
import Profile from "./Profile";

const SUMMARY = (scope: "ALL" | "MINE"): DashboardSummary => ({
  scope,
  totals: { open: 6, unassigned: 2, overdue: 1, escalated: 2, awaitingConfirmation: 1 },
  byStatus: { SUBMITTED: 2, ASSIGNED: 1, IN_PROGRESS: 2, ON_HOLD: 1, RESOLVED: 1, CLOSED: 3, CANCELLED: 0 },
  byPriority: { LOW: 1, MEDIUM: 3, HIGH: 1, CRITICAL: 1 },
  sla: { resolvedLast30Days: 4, compliancePercent: 75, avgResolutionHours: 6.5 },
  createdPerDay: Array.from({ length: 7 }, (_, i) => ({ date: `2026-03-0${i + 1}`, count: i })),
  topBuildings: scope === "ALL" ? [{ name: "Main Tower", openTickets: 4 }] : [],
  technicianWorkload: scope === "ALL" ? [{ technician: { id: 9, name: "Pavan Plumber" }, openTickets: 3, workload: 7 }] : [],
});

const app = (route: string) =>
  renderAt(
    <Routes>
      <Route path="/login" element={<p>login page</p>} />
      <Route element={<ShellRoute />}><Route path="/about" element={<About />} /></Route>
      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/profile" element={<Profile />} />
        </Route>
      </Route>
    </Routes>,
    { route },
  );

beforeEach(() => vi.restoreAllMocks());

describe("Dashboard", () => {
  it("shows the facility overview to a manager, including buildings and technician workload", async () => {
    signIn("MANAGER", { "/dashboard": SUMMARY("ALL") });
    app("/");
    expect(await screen.findByText("Facility overview")).toBeInTheDocument();
    expect(screen.getByText("Waiting for assignment").previousSibling).toHaveTextContent("2");
    expect(screen.getByText("Overdue").previousSibling).toHaveTextContent("1");
    expect(screen.getByText("Main Tower")).toBeInTheDocument();
    expect(screen.getByText("Pavan Plumber")).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("6.5 h")).toBeInTheDocument();
  });

  it("shows a requester only their own numbers, with no facility-wide sections", async () => {
    signIn("REQUESTER", { "/dashboard": SUMMARY("MINE") }, { firstName: "Priya" });
    app("/");
    expect(await screen.findByText("Your tickets, Priya")).toBeInTheDocument();
    expect(screen.queryByText("Waiting for assignment")).not.toBeInTheDocument();
    expect(screen.queryByText("Busiest buildings")).not.toBeInTheDocument();
    expect(screen.queryByText("Technician workload")).not.toBeInTheDocument();
  });

  it("says so, instead of showing 0%, when nothing was resolved recently", async () => {
    signIn("MANAGER", { "/dashboard": { ...SUMMARY("ALL"), sla: { resolvedLast30Days: 0, compliancePercent: null, avgResolutionHours: null } } });
    app("/");
    expect(await screen.findByText("No tickets were resolved in the last 30 days.")).toBeInTheDocument();
  });

  it("shows an error if the dashboard cannot load", async () => {
    vi.spyOn(api, "get").mockImplementation(async (url: string) => {
      if (url === "/auth/me") return { data: { id: 1, email: "a@x.com", firstName: "A", lastName: "B", phone: "", role: "MANAGER", specialty: null, isActive: true, createdAt: "2026-01-01T00:00:00Z" } };
      throw apiError(500, { code: "server_error", message: "An unexpected error occurred." });
    });
    tokenStore.set({ accessToken: "A", refreshToken: "R" });
    app("/");
    expect(await screen.findByRole("alert")).toHaveTextContent("unexpected error");
  });
});

describe("Layout", () => {
  it("shows the signed-in user and signs out", async () => {
    signIn("TECHNICIAN", { "/dashboard": SUMMARY("MINE") });
    const post = vi.spyOn(api, "post").mockResolvedValue({});
    app("/");
    expect(await screen.findByRole("navigation", { name: "Main" })).toHaveTextContent("TECHNICIAN");
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("login page")).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/auth/logout", { refreshToken: "R" });
  });
});

describe("About", () => {
  it("is readable without signing in", async () => {
    app("/about");
    expect(await screen.findByText("About FixTrack")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to sign in" })).toBeInTheDocument();
  });

  it("appears inside the app shell for signed-in users", async () => {
    signIn("REQUESTER");
    app("/about");
    expect(await screen.findByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to dashboard" })).toBeInTheDocument();
  });
});

describe("Profile", () => {
  it("updates the editable fields and keeps email and role read-only", async () => {
    signIn("REQUESTER", {});
    const patch = vi.spyOn(api, "patch").mockResolvedValue({ data: {} });
    app("/profile");
    await userEvent.type(await screen.findByLabelText("Phone"), "9999999999");
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Profile updated.");
    expect(patch).toHaveBeenCalledWith("/users/me", { firstName: "Test", lastName: "User", phone: "9999999999" });
    expect(screen.getByLabelText("Email")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Role")).toHaveAttribute("readonly");
  });

  it("changes the password, keeps this device signed in and stores the fresh session", async () => {
    signIn("REQUESTER", {});
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: { accessToken: "A2", refreshToken: "R2", expiresIn: 900, user: { id: 1, email: "requester@x.com", firstName: "Test", lastName: "User", phone: "", role: "REQUESTER", specialty: null, isActive: true, createdAt: "2026-01-01T00:00:00Z" } } });
    app("/profile");
    await userEvent.type(await screen.findByLabelText("Current password"), "Old-Pass!1234");
    await userEvent.type(screen.getByLabelText("New password"), "Brand-New-Pass#77");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "Brand-New-Pass#77");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText(/Your other devices were signed out/)).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/auth/change-password", { currentPassword: "Old-Pass!1234", newPassword: "Brand-New-Pass#77" });
    expect(tokenStore.get()).toEqual({ accessToken: "A2", refreshToken: "R2" });
    expect(screen.queryByText("login page")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Current password")).toHaveValue(""); // the form is cleared
  });

  it("shows the server's message for a wrong current password", async () => {
    signIn("REQUESTER", {});
    vi.spyOn(api, "post").mockRejectedValue(apiError(400, { code: "bad_request", message: "Current password is incorrect.", details: [{ field: "currentPassword", message: "Current password is incorrect." }] }));
    app("/profile");
    await userEvent.type(await screen.findByLabelText("Current password"), "nope");
    await userEvent.type(screen.getByLabelText("New password"), "Brand-New-Pass#77");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "Brand-New-Pass#77");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() => expect(screen.getByText("Current password is incorrect.")).toBeInTheDocument());
  });

  it("rejects mismatched new passwords locally", async () => {
    signIn("REQUESTER", {});
    const post = vi.spyOn(api, "post");
    app("/profile");
    await userEvent.type(await screen.findByLabelText("Current password"), "x");
    await userEvent.type(screen.getByLabelText("New password"), "Brand-New-Pass#77");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "different");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("Passwords do not match.")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });
});
