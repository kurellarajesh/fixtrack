import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import type { ChatMessage } from "../api/types";
import { ProtectedRoute } from "../auth/ProtectedRoute";
import { signIn } from "../test/helpers";
import { apiError, renderAt } from "../test/utils";
import Layout from "./Layout";

const HISTORY: ChatMessage[] = [
  { id: 1, role: "user", content: "What is escalation?", createdAt: "2026-03-02T09:00:00Z" },
  { id: 2, role: "assistant", content: "It alerts managers when a deadline is missed.", createdAt: "2026-03-02T09:00:01Z" },
];

function app(history: ChatMessage[] = []) {
  signIn("REQUESTER", { "/chat/history": history, "/notifications/unread-count": { count: 0 } });
  return renderAt(<Routes><Route element={<ProtectedRoute />}><Route element={<Layout />}><Route path="/" element={<p>home</p>} /></Route></Route></Routes>);
}
const openPanel = async () => userEvent.click(await screen.findByRole("button", { name: "Ask the assistant" }));

beforeEach(() => vi.restoreAllMocks());

describe("chat assistant", () => {
  it("is closed by default and greets the user when there is no history", async () => {
    app();
    await screen.findByRole("button", { name: "Ask the assistant" });
    expect(screen.queryByRole("region", { name: "Assistant" })).not.toBeInTheDocument();
    await openPanel();
    expect(await screen.findByText(/Ask me how anything in FixTrack works/)).toBeInTheDocument();
  });

  it("loads the saved conversation when opened", async () => {
    app(HISTORY);
    await openPanel();
    expect(await screen.findByText("What is escalation?")).toBeInTheDocument();
    expect(screen.getByText("It alerts managers when a deadline is missed.")).toBeInTheDocument();
  });

  it("sends a question and shows the assistant's reply", async () => {
    app();
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: { id: 9, role: "assistant", content: "Click Report a problem.", createdAt: "2026-03-02T09:05:00Z" } });
    await openPanel();
    await userEvent.type(await screen.findByLabelText("Message"), "How do I report a leak?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Click Report a problem.")).toBeInTheDocument();
    expect(screen.getByText("How do I report a leak?")).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/chat", { message: "How do I report a leak?" });
    expect(screen.getByLabelText("Message")).toHaveValue("");
  });

  it("keeps the question and explains when the assistant is unavailable", async () => {
    app();
    vi.spyOn(api, "post").mockRejectedValue(apiError(503, { code: "service_unavailable", message: "The assistant is not available right now." }));
    await openPanel();
    await userEvent.type(await screen.findByLabelText("Message"), "Hello?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("not available right now");
    expect(screen.getByLabelText("Message")).toHaveValue("Hello?");
    expect(screen.queryByText("Hello?", { selector: ".msg" })).not.toBeInTheDocument();
  });

  it("does not send blank messages", async () => {
    app();
    const post = vi.spyOn(api, "post");
    await openPanel();
    await screen.findByLabelText("Message");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Message"), "   ");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
  });

  it("clears the conversation after confirmation", async () => {
    app(HISTORY);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const del = vi.spyOn(api, "delete").mockResolvedValue({});
    await openPanel();
    await userEvent.click(await screen.findByRole("button", { name: "Clear" }));
    await waitFor(() => expect(del).toHaveBeenCalledWith("/chat/history"));
    expect(await screen.findByText(/Ask me how anything/)).toBeInTheDocument();
    expect(screen.queryByText("What is escalation?")).not.toBeInTheDocument();
  });

  it("can be closed again", async () => {
    app();
    await openPanel();
    await userEvent.click(await screen.findByRole("button", { name: "Close assistant" }));
    expect(screen.queryByRole("region", { name: "Assistant" })).not.toBeInTheDocument();
  });
});
