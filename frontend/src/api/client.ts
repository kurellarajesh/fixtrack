import axios, { type InternalAxiosRequestConfig } from "axios";
import type { Session } from "./types";

const API_URL = import.meta.env.VITE_API_URL || "/api/v1";
const STORAGE_KEY = "ft_tokens";

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export const tokenStore = {
  get(): Tokens | null {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    } catch {
      return null;
    }
  },
  set(tokens: Tokens) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }));
  },
  clear() {
    localStorage.removeItem(STORAGE_KEY);
  },
};

export const api = axios.create({ baseURL: API_URL });

// Attach the access token to every request.
api.interceptors.request.use((config) => {
  const tokens = tokenStore.get();
  if (tokens?.accessToken) config.headers.Authorization = `Bearer ${tokens.accessToken}`;
  return config;
});

// When the short-lived access token expires, refresh once and replay the request. Requests that fail at the same moment
// share one refresh call: the server rotates refresh tokens, so a second parallel refresh would be treated as token theft.
let refreshing: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  const tokens = tokenStore.get();
  if (!tokens?.refreshToken) throw new Error("No refresh token");
  const { data } = await axios.post<Session>(`${API_URL}/auth/refresh`, { refreshToken: tokens.refreshToken });
  tokenStore.set(data); // the old refresh token is now revoked; keep the new pair
  return data.accessToken;
}

type Retryable = InternalAxiosRequestConfig & { _retried?: boolean };

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config as Retryable | undefined;
    const url = original?.url ?? "";
    const isAuthCall = url.includes("/auth/login") || url.includes("/auth/refresh") || url.includes("/auth/register");
    if (error.response?.status === 401 && original && !original._retried && !isAuthCall && tokenStore.get()?.refreshToken) {
      original._retried = true;
      try {
        refreshing = refreshing ?? refreshAccessToken().finally(() => (refreshing = null));
        const accessToken = await refreshing;
        original.headers.Authorization = `Bearer ${accessToken}`;
        return api(original);
      } catch {
        tokenStore.clear();
        window.dispatchEvent(new Event("ft:logout")); // tell the app the session is over
      }
    }
    return Promise.reject(error);
  },
);

interface ApiErrorBody {
  error?: { code?: string; message?: string; details?: unknown };
}

const bodyOf = (error: unknown): ApiErrorBody["error"] | undefined => (error as { response?: { data?: ApiErrorBody } })?.response?.data?.error;

/** Field-level errors from a validation response, e.g. { email: "Enter a valid email address." }. */
export function fieldErrors(error: unknown): Record<string, string> {
  const details = bodyOf(error)?.details;
  const out: Record<string, string> = {};
  if (Array.isArray(details)) {
    for (const d of details as { field?: string; message?: string }[]) {
      if (d.field && d.message && !out[d.field]) out[d.field] = d.message;
    }
  }
  return out;
}

/** Turns any API error into one readable sentence. */
export function errorMessage(error: unknown): string {
  const body = bodyOf(error);
  if (!body) {
    const status = (error as { response?: { status?: number } })?.response?.status;
    return status ? `Request failed (HTTP ${status}).` : "Cannot reach the server. Please try again.";
  }
  const fields = Object.entries(fieldErrors(error));
  if (body.code === "validation_error" && fields.length) return fields.map(([f, m]) => `${f}: ${m}`).join(" | ");
  return body.message || "Something went wrong.";
}
