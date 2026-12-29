import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import type { AppNotification } from "../api/types";
import { ProtectedRoute } from "../auth/ProtectedRoute";
import Layout from "../components/Layout";
import { NOTIFICATIONS_CHANGED } from "../hooks/useUnreadCount";
import { page, signIn } from "../test/helpers";
import { renderAt } from "../test/utils";
import Notifications from "./Notifications";

const N = (id: number, over: Partial<AppNotification> = {}): AppNotification => ({ id, workOrderId: 7, type: "ASSIGNED", message: `Message ${id}`, isRead: false, createdAt: "2026-03-02T09:00:00Z", ...over });

const app = (route = "/notifications") =>
  renderAt(
    <Routes><Route element={<ProtectedRoute />}><Route element={<Layout />}><Route path="/notifications" element={<Notifications />} /><Route path="/" element={<p>home</p>} /></Route></Route></Routes>,
    { route },
  );

beforeEach(() => vi.restoreAllMocks());

describe("notifications page", () => {
  it("lists notifications, links to the ticket, and marks one as read", async () => {
    const get = signIn("TECHNICIAN", { "/notifications": page([N(1), N(2, { isRead: true, workOrderId: null, message: "General note" })]), "/notifications/unread-count": { count: 1 } });
    const post = vi.spyOn(api, "post").mockResolvedValue({});
    app();
    expect(await screen.findByRole("link", { name: "Message 1" })).toHaveAttribute("href", "/tickets/7");
    expect(screen.getByText("General note").closest("a")).toBeNull(); // no ticket, so no link
    await userEvent.click(screen.getByRole("button", { name: "Mark as read" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/notifications/1/read"));
    await waitFor(() => expect(get.mock.calls.filter((c) => c[0] === "/notifications").length).toBeGreaterThanOrEqual(2)); // list reloaded
  });

  it("marks everything as read", async () => {
    signIn("TECHNICIAN", { "/notifications": page([N(1), N(2)]), "/notifications/unread-count": { count: 2 } });
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: { updated: 2 } });
    app();
    await userEvent.click(await screen.findByRole("button", { name: "Mark all as read" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/notifications/read-all"));
  });

  it("filters to unread only and sends that to the API", async () => {
    const get = signIn("TECHNICIAN", { "/notifications": page([N(1)]), "/notifications/unread-count": { count: 1 } });
    app();
    await screen.findByRole("link", { name: "Message 1" });
    await userEvent.click(screen.getByLabelText("Unread only"));
    await waitFor(() => expect(get).toHaveBeenCalledWith("/notifications", { params: { unreadOnly: true, page: 1 } }));
  });

  it("shows friendly empty states", async () => {
    signIn("TECHNICIAN", { "/notifications": page([]), "/notifications/unread-count": { count: 0 } });
    app();
    expect(await screen.findByText("No notifications yet.")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Unread only"));
    expect(await screen.findByText("You have no unread notifications.")).toBeInTheDocument();
  });
});

describe("unread badge in the menu", () => {
  it("shows the unread count next to Notifications and hides it at zero", async () => {
    signIn("MANAGER", { "/notifications": page([]), "/notifications/unread-count": { count: 3 } });
    const first = app("/");
    expect(await screen.findByLabelText("3 unread")).toBeInTheDocument();
    first.unmount();
    vi.restoreAllMocks();
    signIn("MANAGER", { "/notifications/unread-count": { count: 0 } });
    app("/");
    await screen.findByText("home");
    expect(screen.queryByLabelText(/unread/)).not.toBeInTheDocument();
  });

  it("refreshes straight away when notifications change", async () => {
    let count = 2;
    signIn("MANAGER", { "/notifications/unread-count": () => ({ count }) });
    app("/");
    expect(await screen.findByLabelText("2 unread")).toBeInTheDocument();
    count = 0;
    act(() => { window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED)); });
    await waitFor(() => expect(screen.queryByLabelText(/unread/)).not.toBeInTheDocument());
  });

  it("polls again after thirty seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let count = 1;
      signIn("MANAGER", { "/notifications/unread-count": () => ({ count }) });
      app("/");
      expect(await screen.findByLabelText("1 unread")).toBeInTheDocument();
      count = 5;
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      expect(await screen.findByLabelText("5 unread")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a failed poll never disturbs the page", async () => {
    signIn("MANAGER", {}); // the unread-count route is not mocked, so the poll fails
    app("/");
    expect(await screen.findByText("home")).toBeInTheDocument();
    expect(screen.queryByLabelText(/unread/)).not.toBeInTheDocument();
  });
});
