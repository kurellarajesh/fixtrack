import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, tokenStore } from "../api/client";
import { ProtectedRoute } from "../auth/ProtectedRoute";
import { inStatus, makeTicket } from "../test/fixtures";
import { page, signIn } from "../test/helpers";
import { apiError, renderAt } from "../test/utils";
import TicketDetail from "./TicketDetail";
import TicketNew from "./TicketNew";
import Tickets from "./Tickets";

const wrap = (path: string, element: React.ReactElement, route: string) =>
  renderAt(<Routes><Route element={<ProtectedRoute />}><Route path={path} element={element} /></Route></Routes>, { route });

beforeEach(() => vi.restoreAllMocks());

describe("ticket list", () => {
  it("lists tickets with badges, assignee and a countdown, linking to the detail page", async () => {
    signIn("MANAGER", { "/work-orders": page([makeTicket({ priority: "HIGH", escalationLevel: 2, assignee: { id: 2, name: "Pavan Plumber" } }), makeTicket({ id: 8, ticketNumber: "WO-2026-00008", title: "Broken door" })]) });
    wrap("/tickets", <Tickets />, "/tickets");
    expect(await screen.findByRole("link", { name: "WO-2026-00007" })).toHaveAttribute("href", "/tickets/7");
    expect(screen.getByText("Escalated L2")).toBeInTheDocument();
    expect(screen.getByText("Pavan Plumber")).toBeInTheDocument();
    expect(screen.getByText("Unassigned")).toBeInTheDocument();
    expect(screen.getAllByText("2h 30m").length).toBeGreaterThan(0);
  });

  it("sends the filters to the API and drops empty ones", async () => {
    const get = signIn("MANAGER", { "/work-orders": page([makeTicket()]) });
    wrap("/tickets", <Tickets />, "/tickets");
    await screen.findByRole("link", { name: "WO-2026-00007" });
    expect(get).toHaveBeenCalledWith("/work-orders", { params: { sort: "newest", page: 1 } });
    await userEvent.selectOptions(screen.getByLabelText("Status filter"), "IN_PROGRESS");
    await userEvent.click(screen.getByLabelText("Overdue only"));
    await waitFor(() => expect(get).toHaveBeenCalledWith("/work-orders", { params: { status: "IN_PROGRESS", overdue: true, sort: "newest", page: 1 } }));
  });

  it("shows an empty state and API errors", async () => {
    signIn("REQUESTER", { "/work-orders": page([]) });
    const first = wrap("/tickets", <Tickets />, "/tickets");
    expect(await screen.findByText("No tickets found.")).toBeInTheDocument();
    first.unmount();
    vi.restoreAllMocks();
    vi.spyOn(api, "get").mockImplementation(async (url: string) => {
      if (url === "/auth/me") return { data: { id: 1, email: "a@x.com", firstName: "A", lastName: "B", phone: "", role: "REQUESTER", specialty: null, isActive: true, createdAt: "2026-01-01T00:00:00Z" } };
      throw apiError(500, { code: "server_error", message: "An unexpected error occurred." });
    });
    wrap("/tickets", <Tickets />, "/tickets");
    expect(await screen.findByRole("alert")).toHaveTextContent("unexpected error");
  });
});

describe("report a problem", () => {
  const BUILDINGS = [{ id: 1, name: "Main Tower", address: "", isActive: true }, { id: 2, name: "East Annex", address: "", isActive: true }];

  async function fillIn() {
    await screen.findByRole("option", { name: "Main Tower" });
    await userEvent.type(screen.getByLabelText("What is wrong?"), "Flickering lights");
    await userEvent.type(screen.getByLabelText("Details"), "They flicker every few minutes.");
    await userEvent.selectOptions(screen.getByLabelText("Building"), "2");
    await userEvent.type(screen.getByLabelText("Where in the building?"), "Lobby");
    await userEvent.selectOptions(screen.getByLabelText("Category"), "ELECTRICAL");
  }
  const route = (
    <Routes><Route element={<ProtectedRoute />}><Route path="/tickets/new" element={<TicketNew />} /><Route path="/tickets/:id" element={<p>detail page</p>} /></Route></Routes>
  );

  it("a requester submits the form, without a priority, and lands on the new ticket", async () => {
    signIn("REQUESTER", { "/buildings": BUILDINGS });
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: makeTicket({ id: 12 }) });
    renderAt(route, { route: "/tickets/new" });
    await fillIn();
    expect(screen.queryByLabelText("Priority")).not.toBeInTheDocument();
    expect(screen.getByText(/A manager will review the ticket/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Submit ticket" }));
    expect(await screen.findByText("detail page")).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/work-orders", { title: "Flickering lights", description: "They flicker every few minutes.", buildingId: 2, locationDetail: "Lobby", category: "ELECTRICAL" });
  });

  it("a manager can choose the priority", async () => {
    signIn("MANAGER", { "/buildings": BUILDINGS });
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: makeTicket({ id: 13 }) });
    renderAt(route, { route: "/tickets/new" });
    await fillIn();
    await userEvent.selectOptions(screen.getByLabelText("Priority"), "CRITICAL");
    await userEvent.click(screen.getByRole("button", { name: "Submit ticket" }));
    await screen.findByText("detail page");
    expect(post.mock.calls[0]![1]).toMatchObject({ priority: "CRITICAL" });
  });

  it("shows field errors from the server next to the fields", async () => {
    signIn("REQUESTER", { "/buildings": BUILDINGS });
    vi.spyOn(api, "post").mockRejectedValue(apiError(400, { code: "validation_error", message: "Validation failed.", details: [{ field: "title", message: "Title must be at least 3 characters." }, { field: "buildingId", message: "That building is no longer active." }] }));
    renderAt(route, { route: "/tickets/new" });
    await fillIn();
    await userEvent.click(screen.getByRole("button", { name: "Submit ticket" }));
    expect(await screen.findByText("Title must be at least 3 characters.")).toBeInTheDocument();
    expect(screen.getByText("That building is no longer active.")).toBeInTheDocument();
  });

  it("shows a general error when the server refuses without field details", async () => {
    signIn("REQUESTER", { "/buildings": BUILDINGS });
    vi.spyOn(api, "post").mockRejectedValue(apiError(403, { code: "permission_denied", message: "Only managers can set a ticket's priority." }));
    renderAt(route, { route: "/tickets/new" });
    await fillIn();
    await userEvent.click(screen.getByRole("button", { name: "Submit ticket" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only managers can set");
  });
});

describe("ticket detail: what each person can do", () => {
  const detail = (role: Parameters<typeof signIn>[0], ticket = makeTicket(), userOver: Parameters<typeof signIn>[2] = {}, extra: Record<string, unknown> = {}) => {
    signIn(role, { "/work-orders/7": ticket, ...extra }, userOver);
    return wrap("/tickets/:id", <TicketDetail />, "/tickets/7");
  };
  const buttons = () => screen.queryAllByRole("button").map((b) => b.textContent);

  it("shows the ticket, its SLA state and the timeline", async () => {
    detail("MANAGER", makeTicket({ priority: "HIGH", escalationLevel: 1 }));
    expect(await screen.findByText("WO-2026-00007: Tap running in the kitchenette")).toBeInTheDocument();
    expect(screen.getByText("Escalated level 1")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Ticket timeline" })).toHaveTextContent("Ticket created.");
    expect(screen.getByText("Priya Requester")).toBeInTheDocument();
  });

  it("the requester of an unassigned ticket can only cancel it (and comment)", async () => {
    detail("REQUESTER", makeTicket(), { id: 1 });
    await screen.findByText(/WO-2026-00007/);
    expect(buttons()).toEqual(["Cancel ticket", "Add comment"]);
  });

  it("the assigned technician can start work but not cancel or reassign", async () => {
    detail("TECHNICIAN", inStatus("ASSIGNED"), { id: 2 });
    await screen.findByText(/WO-2026-00007/);
    expect(buttons()).toContain("Start work");
    expect(buttons()).not.toContain("Cancel ticket");
    expect(buttons()).not.toContain("Reassign");
  });

  it("a manager sees workflow actions plus assignment and priority tools", async () => {
    detail("MANAGER", inStatus("IN_PROGRESS"));
    await screen.findByText(/WO-2026-00007/);
    expect(buttons()).toEqual(expect.arrayContaining(["Put on hold", "Mark resolved", "Cancel ticket", "Reassign", "Change"]));
    expect(screen.getByLabelText("New priority")).toBeInTheDocument();
  });

  it("someone unrelated to the ticket gets no workflow buttons", async () => {
    detail("TECHNICIAN", inStatus("ASSIGNED"), { id: 99 });
    await screen.findByText(/WO-2026-00007/);
    expect(buttons()).not.toContain("Start work");
  });

  it("closed tickets offer no actions and no comment box", async () => {
    detail("MANAGER", inStatus("CLOSED"));
    await screen.findByText(/WO-2026-00007/);
    expect(buttons()).toEqual([]);
    expect(screen.queryByLabelText("Add a comment")).not.toBeInTheDocument();
  });

  it("shows the server's message when the ticket cannot be found", async () => {
    tokenStore.set({ accessToken: "A", refreshToken: "R" });
    vi.spyOn(api, "get").mockImplementation(async (url: string) => {
      if (url === "/auth/me") return { data: { id: 1, email: "a@x.com", firstName: "A", lastName: "B", phone: "", role: "REQUESTER", specialty: null, isActive: true, createdAt: "2026-01-01T00:00:00Z" } };
      throw apiError(404, { code: "not_found", message: "Work order not found." });
    });
    wrap("/tickets/:id", <TicketDetail />, "/tickets/7");
    expect(await screen.findByRole("alert")).toHaveTextContent("Work order not found.");
  });
});

describe("ticket detail: doing things", () => {
  const detail = (role: Parameters<typeof signIn>[0], ticket: ReturnType<typeof makeTicket>, userOver: Parameters<typeof signIn>[2] = {}, extra: Record<string, unknown> = {}) => {
    signIn(role, { "/work-orders/7": ticket, ...extra }, userOver);
    return wrap("/tickets/:id", <TicketDetail />, "/tickets/7");
  };

  it("starts work immediately (no note needed) and shows the new state", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: inStatus("IN_PROGRESS") });
    detail("TECHNICIAN", inStatus("ASSIGNED"), { id: 2 });
    await userEvent.click(await screen.findByRole("button", { name: "Start work" }));
    expect(post).toHaveBeenCalledWith("/work-orders/7/transition", { to: "IN_PROGRESS" });
    expect(await screen.findByRole("status")).toHaveTextContent("Start work: done.");
    expect(await screen.findByRole("button", { name: "Mark resolved" })).toBeInTheDocument(); // the next step appears
  });

  it("asks for a reason before putting a ticket on hold, and will not submit it empty", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: inStatus("ON_HOLD", { onHoldSince: "2026-03-02T12:00:00Z", sla: { response: "MET", resolution: "PAUSED", minutesToResolutionDue: null, overdue: false } }) });
    detail("TECHNICIAN", inStatus("IN_PROGRESS"), { id: 2 });
    await userEvent.click(await screen.findByRole("button", { name: "Put on hold" }));
    const submit = screen.getByRole("button", { name: "Put on hold" });
    expect(submit).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Why is it on hold? (e.g. waiting for a part)"), "Waiting for a washer");
    await userEvent.click(submit);
    await waitFor(() => expect(post).toHaveBeenCalledWith("/work-orders/7/transition", { to: "ON_HOLD", note: "Waiting for a washer" }));
    expect(await screen.findByText("The clock is paused.")).toBeInTheDocument();
  });

  it("lets the requester cancel without a reason (it is optional)", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: makeTicket({ status: "CANCELLED" }) });
    detail("REQUESTER", makeTicket(), { id: 1 });
    await userEvent.click(await screen.findByRole("button", { name: "Cancel ticket" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Cancel ticket" }).at(-1)!);
    await waitFor(() => expect(post).toHaveBeenCalledWith("/work-orders/7/transition", { to: "CANCELLED" }));
  });

  it("the requester can reopen a resolved ticket with a reason", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: inStatus("IN_PROGRESS", { reopenCount: 1 }) });
    detail("REQUESTER", inStatus("RESOLVED", { resolutionNotes: "Replaced washer" }), { id: 1 });
    expect(await screen.findByText(/Resolution: Replaced washer/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reopen" }));
    await userEvent.type(screen.getByLabelText("What is still wrong?"), "It is leaking again");
    await userEvent.click(screen.getAllByRole("button", { name: "Reopen" }).at(-1)!);
    await waitFor(() => expect(post).toHaveBeenCalledWith("/work-orders/7/transition", { to: "IN_PROGRESS", note: "It is leaking again" }));
    expect(await screen.findByText("1 time(s)")).toBeInTheDocument();
  });

  it("shows the server's explanation when a move is refused, and keeps the page usable", async () => {
    vi.spyOn(api, "post").mockRejectedValue(apiError(409, { code: "conflict", message: "A ticket that is RESOLVED cannot become IN_PROGRESS." }));
    detail("TECHNICIAN", inStatus("ASSIGNED"), { id: 2 });
    await userEvent.click(await screen.findByRole("button", { name: "Start work" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("cannot become IN_PROGRESS");
    expect(screen.getByRole("button", { name: "Start work" })).toBeInTheDocument();
  });

  it("adds a comment and clears the box", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: makeTicket({ events: [{ id: 2, type: "COMMENT", actor: { id: 1, name: "Priya Requester" }, fromStatus: null, toStatus: null, message: "It is getting worse.", createdAt: "2026-03-02T10:00:00Z" }] }) });
    detail("REQUESTER", makeTicket(), { id: 1 });
    await userEvent.type(await screen.findByLabelText("Add a comment"), "It is getting worse.");
    await userEvent.click(screen.getByRole("button", { name: "Add comment" }));
    expect(await screen.findByText("It is getting worse.", { selector: "div" })).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/work-orders/7/comments", { message: "It is getting worse." });
    expect(screen.getByLabelText("Add a comment")).toHaveValue("");
  });

  it("a manager opens the ranked suggestions and assigns a technician", async () => {
    const suggestions = [
      { rank: 1, technician: { id: 2, name: "Pavan Plumber", specialty: "PLUMBING" }, specialtyMatch: "EXACT", openTickets: 1, workload: 2 },
      { rank: 2, technician: { id: 3, name: "Elena Electrician", specialty: "ELECTRICAL" }, specialtyMatch: "OTHER", openTickets: 0, workload: 0 },
    ];
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: inStatus("ASSIGNED") });
    detail("MANAGER", makeTicket(), {}, { "/work-orders/7/suggestions": suggestions });
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }));
    const row = (await screen.findByText("Pavan Plumber")).closest("tr")!;
    expect(within(row).getByText("Specialist")).toBeInTheDocument();
    expect(screen.getByText("Other specialty")).toBeInTheDocument();
    await userEvent.click(within(row).getByRole("button", { name: "Assign" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/work-orders/7/assign", { assigneeId: 2 }));
    expect(await screen.findByRole("status")).toHaveTextContent("Technician assigned.");
  });

  it("a manager can auto-assign the best match", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: inStatus("ASSIGNED") });
    detail("MANAGER", makeTicket(), {}, { "/work-orders/7/suggestions": [{ rank: 1, technician: { id: 2, name: "Pavan Plumber", specialty: "PLUMBING" }, specialtyMatch: "EXACT", openTickets: 0, workload: 0 }] });
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }));
    await userEvent.click(await screen.findByRole("button", { name: "Auto-assign best match" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/work-orders/7/auto-assign"));
  });

  it("explains when there is nobody available to assign", async () => {
    detail("MANAGER", makeTicket(), {}, { "/work-orders/7/suggestions": [] });
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }));
    expect(await screen.findByText(/no other active technician/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Auto-assign best match" })).toBeDisabled();
  });

  it("a manager changes the priority and sees the recalculated ticket", async () => {
    const put = vi.spyOn(api, "put").mockResolvedValue({ data: makeTicket({ priority: "CRITICAL" }) });
    detail("MANAGER", makeTicket());
    await userEvent.selectOptions(await screen.findByLabelText("New priority"), "CRITICAL");
    await userEvent.click(screen.getByRole("button", { name: "Change" }));
    await waitFor(() => expect(put).toHaveBeenCalledWith("/work-orders/7/priority", { priority: "CRITICAL" }));
    expect(await screen.findByRole("status")).toHaveTextContent("deadlines were recalculated");
    expect(screen.getAllByText("Critical").length).toBeGreaterThan(0);
  });
});
