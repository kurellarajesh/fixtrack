import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, errorMessage, fieldErrors, tokenStore } from "./client";

const apiError = (status: number, error: object) => ({ response: { status, data: { error } } });

describe("errorMessage", () => {
  it("uses the message from the standard error envelope", () => {
    expect(errorMessage(apiError(409, { code: "conflict", message: "Already exists.", details: {} }))).toBe("Already exists.");
  });

  it("lists field messages for validation errors", () => {
    const err = apiError(400, { code: "validation_error", message: "Validation failed.", details: [{ field: "email", message: "Enter a valid email address." }, { field: "password", message: "Too short." }] });
    expect(errorMessage(err)).toBe("email: Enter a valid email address. | password: Too short.");
  });

  it("handles non-standard and network errors", () => {
    expect(errorMessage({ response: { status: 500, data: "<html>" } })).toBe("Request failed (HTTP 500).");
    expect(errorMessage(new Error("Network Error"))).toBe("Cannot reach the server. Please try again.");
  });
});

describe("fieldErrors", () => {
  it("maps the first message of each field", () => {
    const err = apiError(400, { details: [{ field: "title", message: "Too short." }, { field: "title", message: "Second." }, { field: "buildingId", message: "Unknown." }] });
    expect(fieldErrors(err)).toEqual({ title: "Too short.", buildingId: "Unknown." });
  });

  it("returns an empty object when there are no field details", () => {
    expect(fieldErrors(new Error("x"))).toEqual({});
    expect(fieldErrors(apiError(409, { details: {} }))).toEqual({});
  });
});

describe("tokenStore", () => {
  it("stores only the two tokens, reads and clears them", () => {
    expect(tokenStore.get()).toBeNull();
    tokenStore.set({ accessToken: "a", refreshToken: "r", extra: "ignored" } as never);
    expect(tokenStore.get()).toEqual({ accessToken: "a", refreshToken: "r" });
    tokenStore.clear();
    expect(tokenStore.get()).toBeNull();
  });

  it("survives corrupted storage", () => {
    localStorage.setItem("ft_tokens", "{not json");
    expect(tokenStore.get()).toBeNull();
  });
});

describe("automatic token refresh", () => {
  const original = api.defaults.adapter;
  const seen: string[] = [];

  // A fake server: only "Bearer NEW" is accepted; anything else is a 401.
  const fakeServer: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
    const auth = String(config.headers.Authorization ?? "");
    seen.push(`${config.url} ${auth}`);
    if (auth === "Bearer NEW") return { data: { ok: true }, status: 200, statusText: "OK", headers: {}, config };
    throw new AxiosError("Unauthorized", "ERR_BAD_REQUEST", config, null, { data: {}, status: 401, statusText: "Unauthorized", headers: {}, config });
  };

  beforeEach(() => {
    seen.length = 0;
    api.defaults.adapter = fakeServer;
    tokenStore.set({ accessToken: "OLD", refreshToken: "R1" });
  });
  afterEach(() => {
    api.defaults.adapter = original;
    vi.restoreAllMocks();
  });

  it("refreshes once, stores the rotated pair, and replays the request", async () => {
    const refresh = vi.spyOn(axios, "post").mockResolvedValue({ data: { accessToken: "NEW", refreshToken: "R2" } });
    const res = await api.get("/work-orders");
    expect(res.data).toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledWith("/api/v1/auth/refresh", { refreshToken: "R1" });
    expect(tokenStore.get()).toEqual({ accessToken: "NEW", refreshToken: "R2" });
  });

  it("shares ONE refresh between requests that fail at the same moment", async () => {
    const refresh = vi.spyOn(axios, "post").mockImplementation(() => new Promise((r) => setTimeout(() => r({ data: { accessToken: "NEW", refreshToken: "R2" } }), 20)));
    const results = await Promise.all([api.get("/a"), api.get("/b"), api.get("/c")]);
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1); // a second use of the rotated token would look like theft to the server
  });

  it("ends the session and tells the app when the refresh fails", async () => {
    vi.spyOn(axios, "post").mockRejectedValue(new Error("refresh token revoked"));
    const onLogout = vi.fn();
    window.addEventListener("ft:logout", onLogout);
    await expect(api.get("/work-orders")).rejects.toBeTruthy();
    window.removeEventListener("ft:logout", onLogout);
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(tokenStore.get()).toBeNull();
  });

  it("does not try to refresh when signing in with a wrong password", async () => {
    const refresh = vi.spyOn(axios, "post");
    await expect(api.post("/auth/login", {})).rejects.toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("does not loop forever if the replayed request is rejected again", async () => {
    vi.spyOn(axios, "post").mockResolvedValue({ data: { accessToken: "STILL-BAD", refreshToken: "R2" } });
    await expect(api.get("/work-orders")).rejects.toBeTruthy();
    expect(seen.filter((s) => s.startsWith("/work-orders"))).toHaveLength(2); // original + one retry
  });
});
