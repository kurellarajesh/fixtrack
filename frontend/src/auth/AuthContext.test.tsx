import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, tokenStore } from "../api/client";
import type { User } from "../api/types";
import { AuthProvider, useAuth } from "./AuthContext";

const USER: User = { id: 1, email: "a@x.com", firstName: "A", lastName: "B", phone: "", role: "ADMIN", specialty: null, isActive: true, createdAt: "2026-01-01T00:00:00Z" };

function Probe() {
  const { user, loading, login, logout, hasRole, adoptSession } = useAuth();
  if (loading) return <p>loading</p>;
  return (
    <div>
      <p>user: {user ? user.email : "none"}</p>
      <p>admin: {String(hasRole("ADMIN"))}</p>
      <button onClick={() => login("a@x.com", "pw")}>login</button>
      <button onClick={logout}>logout</button>
      <button onClick={() => adoptSession({ accessToken: "A2", refreshToken: "R2", expiresIn: 900, user: { ...USER, email: "new@x.com" } })}>adopt</button>
    </div>
  );
}
const renderProbe = () => render(<AuthProvider><Probe /></AuthProvider>);

beforeEach(() => vi.restoreAllMocks());

describe("AuthProvider", () => {
  it("starts signed out when there are no stored tokens", () => {
    renderProbe();
    expect(screen.getByText("user: none")).toBeInTheDocument();
  });

  it("logs in, stores both tokens, and exposes the user and the role helper", async () => {
    vi.spyOn(api, "post").mockResolvedValue({ data: { accessToken: "A", refreshToken: "R", expiresIn: 900, user: USER } });
    renderProbe();
    await userEvent.click(screen.getByText("login"));
    expect(await screen.findByText("user: a@x.com")).toBeInTheDocument();
    expect(screen.getByText("admin: true")).toBeInTheDocument();
    expect(tokenStore.get()).toEqual({ accessToken: "A", refreshToken: "R" });
  });

  it("restores the session from stored tokens", async () => {
    tokenStore.set({ accessToken: "A", refreshToken: "R" });
    vi.spyOn(api, "get").mockResolvedValue({ data: { ...USER, email: "back@x.com", role: "REQUESTER" } });
    renderProbe();
    expect(await screen.findByText("user: back@x.com")).toBeInTheDocument();
    expect(screen.getByText("admin: false")).toBeInTheDocument();
  });

  it("drops stored tokens that the server no longer accepts", async () => {
    tokenStore.set({ accessToken: "bad", refreshToken: "bad" });
    vi.spyOn(api, "get").mockRejectedValue(new Error("401"));
    renderProbe();
    expect(await screen.findByText("user: none")).toBeInTheDocument();
    expect(tokenStore.get()).toBeNull();
  });

  it("logout revokes the refresh token and ends the session even if the call fails", async () => {
    tokenStore.set({ accessToken: "A", refreshToken: "R" });
    vi.spyOn(api, "get").mockResolvedValue({ data: USER });
    const post = vi.spyOn(api, "post").mockRejectedValue(new Error("network"));
    renderProbe();
    await screen.findByText("user: a@x.com");
    await userEvent.click(screen.getByText("logout"));
    await waitFor(() => expect(screen.getByText("user: none")).toBeInTheDocument());
    expect(post).toHaveBeenCalledWith("/auth/logout", { refreshToken: "R" });
    expect(tokenStore.get()).toBeNull();
  });

  it("adoptSession replaces the stored tokens and the user (used after a password change)", async () => {
    renderProbe();
    await userEvent.click(screen.getByText("adopt"));
    expect(await screen.findByText("user: new@x.com")).toBeInTheDocument();
    expect(tokenStore.get()).toEqual({ accessToken: "A2", refreshToken: "R2" });
  });

  it("signs the user out when the API client reports the session is over", async () => {
    tokenStore.set({ accessToken: "A", refreshToken: "R" });
    vi.spyOn(api, "get").mockResolvedValue({ data: USER });
    renderProbe();
    await screen.findByText("user: a@x.com");
    window.dispatchEvent(new Event("ft:logout"));
    expect(await screen.findByText("user: none")).toBeInTheDocument();
  });
});
