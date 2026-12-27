import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, tokenStore } from "../api/client";
import { makeUser } from "../test/helpers";
import { apiError, renderAt } from "../test/utils";
import ForgotPassword from "./ForgotPassword";
import Login from "./Login";
import Register from "./Register";
import ResetPassword from "./ResetPassword";

const type = (label: string, text: string) => userEvent.type(screen.getByLabelText(label), text);
beforeEach(() => vi.restoreAllMocks());

describe("Login", () => {
  const page = <Routes><Route path="/login" element={<Login />} /><Route path="/" element={<p>home page</p>} /></Routes>;

  it("signs in, stores the tokens and goes to the home page", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: { accessToken: "A", refreshToken: "R", expiresIn: 900, user: makeUser("REQUESTER") } });
    renderAt(page, { route: "/login" });
    await type("Email", "a@x.com");
    await type("Password", "secret");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("home page")).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/auth/login", { email: "a@x.com", password: "secret" });
    expect(tokenStore.get()).toEqual({ accessToken: "A", refreshToken: "R" });
  });

  it("shows the server's error and stays on the page", async () => {
    vi.spyOn(api, "post").mockRejectedValue(apiError(401, { code: "not_authenticated", message: "Incorrect email or password." }));
    renderAt(page, { route: "/login" });
    await type("Email", "a@x.com");
    await type("Password", "wrong");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect email or password.");
    expect(screen.queryByText("home page")).not.toBeInTheDocument();
  });

  it("shows the notice passed from another page (e.g. after registering or resetting a password)", async () => {
    renderAt(<Routes><Route path="/login" element={<Login />} /></Routes>, { route: "/login", state: { notice: "Account created. You can sign in now." } });
    expect(await screen.findByRole("status")).toHaveTextContent("Account created. You can sign in now.");
  });
});

describe("Register", () => {
  const page = <Routes><Route path="/register" element={<Register />} /><Route path="/login" element={<p>login page</p>} /></Routes>;

  it("rejects mismatched passwords without calling the API", async () => {
    const post = vi.spyOn(api, "post");
    renderAt(page, { route: "/register" });
    await type("Email", "n@x.com");
    await type("First name", "Nia");
    await type("Password", "Str0ng-Pass!42");
    await type("Confirm password", "different");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Passwords do not match.")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it("shows field errors returned by the server", async () => {
    vi.spyOn(api, "post").mockRejectedValue(apiError(400, { code: "validation_error", message: "Validation failed.", details: [{ field: "password", message: "This password is too common." }] }));
    renderAt(page, { route: "/register" });
    await type("Email", "n@x.com");
    await type("First name", "Nia");
    await type("Password", "password123");
    await type("Confirm password", "password123");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("This password is too common.")).toBeInTheDocument();
  });

  it("registers without sending the confirm field and moves to login", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: {} });
    renderAt(page, { route: "/register" });
    await type("Email", "n@x.com");
    await type("First name", "Nia");
    await type("Password", "Str0ng-Pass!42");
    await type("Confirm password", "Str0ng-Pass!42");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("login page")).toBeInTheDocument();
    const payload = post.mock.calls[0]![1] as Record<string, unknown>;
    expect(payload).toMatchObject({ email: "n@x.com", firstName: "Nia", password: "Str0ng-Pass!42" });
    expect(payload).not.toHaveProperty("confirm");
  });

  it("shows a conflict (duplicate email) as a general message", async () => {
    vi.spyOn(api, "post").mockRejectedValue(apiError(409, { code: "conflict", message: "An account with this email already exists." }));
    renderAt(page, { route: "/register" });
    await type("Email", "n@x.com");
    await type("First name", "Nia");
    await type("Password", "Str0ng-Pass!42");
    await type("Confirm password", "Str0ng-Pass!42");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already exists");
  });
});

describe("ForgotPassword", () => {
  it("shows the generic confirmation message from the API", async () => {
    vi.spyOn(api, "post").mockResolvedValue({ data: { message: "If an account exists for that email, a reset link has been sent." } });
    renderAt(<ForgotPassword />);
    await type("Email", "a@x.com");
    await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("status")).toHaveTextContent("reset link has been sent");
  });
});

describe("ResetPassword", () => {
  const page = <Routes><Route path="/reset-password" element={<ResetPassword />} /><Route path="/login" element={<p>login page</p>} /></Routes>;

  it("explains an incomplete link", () => {
    renderAt(page, { route: "/reset-password" });
    expect(screen.getByText("Invalid reset link")).toBeInTheDocument();
  });

  it("submits the token from the link and returns to login", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: {} });
    renderAt(page, { route: "/reset-password?token=abc-123" });
    await type("New password", "Brand-New-Pass#77");
    await type("Confirm new password", "Brand-New-Pass#77");
    await userEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByText("login page")).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/auth/reset-password", { token: "abc-123", newPassword: "Brand-New-Pass#77" });
  });

  it("shows an expired-link error from the server", async () => {
    vi.spyOn(api, "post").mockRejectedValue(apiError(400, { code: "bad_request", message: "This reset link is invalid or has expired.", details: [{ field: "token", message: "This reset link is invalid or has expired." }] }));
    renderAt(page, { route: "/reset-password?token=old" });
    await type("New password", "Brand-New-Pass#77");
    await type("Confirm new password", "Brand-New-Pass#77");
    await userEvent.click(screen.getByRole("button", { name: "Reset password" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("invalid or has expired"));
  });

  it("shows a weak-password message next to the field", async () => {
    vi.spyOn(api, "post").mockRejectedValue(apiError(400, { code: "validation_error", message: "Validation failed.", details: [{ field: "newPassword", message: "Password must be at least 8 characters." }] }));
    renderAt(page, { route: "/reset-password?token=t" });
    await type("New password", "short1");
    await type("Confirm new password", "short1");
    await userEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByText("Password must be at least 8 characters.")).toBeInTheDocument();
  });
});
