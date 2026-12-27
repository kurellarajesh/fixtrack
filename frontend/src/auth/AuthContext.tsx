import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, tokenStore } from "../api/client";
import type { Role, Session, User } from "../api/types";

interface AuthState {
  user: User | null;
  loading: boolean;
  isAuthenticated: boolean;
  login(email: string, password: string): Promise<User>;
  logout(): Promise<void>;
  refreshUser(): Promise<User>;
  /** Replace the stored session (used after a password change, which returns a fresh one). */
  adoptSession(session: Session): void;
  hasRole(...roles: Role[]): boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(Boolean(tokenStore.get()));

  // On first load, restore the session if tokens are stored.
  useEffect(() => {
    if (!tokenStore.get()) return;
    api
      .get<User>("/auth/me")
      .then(({ data }) => setUser(data))
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false));
  }, []);

  // The API client fires this when a token refresh fails (session expired or revoked).
  useEffect(() => {
    const onLogout = () => setUser(null);
    window.addEventListener("ft:logout", onLogout);
    return () => window.removeEventListener("ft:logout", onLogout);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const { data } = await api.post<Session>("/auth/login", { email, password });
    tokenStore.set(data);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    const tokens = tokenStore.get();
    try {
      // Revokes the refresh token on the server so it cannot be reused.
      if (tokens?.refreshToken) await api.post("/auth/logout", { refreshToken: tokens.refreshToken });
    } catch {
      /* even if the server call fails, the local session must end */
    }
    tokenStore.clear();
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    const { data } = await api.get<User>("/auth/me");
    setUser(data);
    return data;
  }, []);

  const adoptSession = useCallback((session: Session) => {
    tokenStore.set(session);
    setUser(session.user);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      login,
      logout,
      refreshUser,
      adoptSession,
      hasRole: (...roles: Role[]) => Boolean(user && roles.includes(user.role)),
    }),
    [user, loading, login, logout, refreshUser, adoptSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
