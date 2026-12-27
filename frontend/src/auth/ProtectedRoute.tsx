import { Navigate, Outlet, useLocation } from "react-router-dom";
import type { Role } from "../api/types";
import { useAuth } from "./AuthContext";

/** Only signed-in users get through. Others are sent to /login and returned here afterwards. */
export function ProtectedRoute() {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();
  if (loading) return <p className="muted" style={{ padding: "2rem" }}>Loading...</p>;
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

/** Restricts a section to certain roles. The API enforces this too; this only avoids showing dead ends. */
export function RoleRoute({ roles }: { roles: Role[] }) {
  const { hasRole } = useAuth();
  if (!hasRole(...roles)) {
    return (
      <div className="card">
        <h1>Not authorized</h1>
        <p className="muted">Your role does not have access to this page.</p>
      </div>
    );
  }
  return <Outlet />;
}
