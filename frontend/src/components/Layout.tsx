import { NavLink, Outlet, useNavigate } from "react-router-dom";
import type { Role } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { useUnreadCount } from "../hooks/useUnreadCount";
import ChatWidget from "./ChatWidget";

interface NavItem {
  to: string;
  label: string;
  end?: boolean;
  roles?: Role[];
}

// Only pages that exist are listed. `roles` limits who sees the link (the API enforces access as well).
export const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Dashboard", end: true },
  { to: "/tickets", label: "Tickets", end: true },
  { to: "/tickets/new", label: "Report a problem" },
  { to: "/notifications", label: "Notifications" },
  { to: "/sla", label: "SLA targets", roles: ["ADMIN", "MANAGER"] },
  { to: "/admin/users", label: "Users", roles: ["ADMIN"] },
  { to: "/admin/buildings", label: "Buildings", roles: ["ADMIN"] },
  { to: "/profile", label: "My profile" },
  { to: "/about", label: "About" },
];

export default function Layout() {
  const { user, logout, hasRole } = useAuth();
  const navigate = useNavigate();
  const unread = useUnreadCount(true);

  async function signOut() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="layout">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">FixTrack</div>
        {NAV_ITEMS.filter((item) => !item.roles || hasRole(...item.roles)).map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => (isActive ? "active" : "")}>
            {item.label}
            {item.to === "/notifications" && unread > 0 && <span className="pill" aria-label={`${unread} unread`}>{unread}</span>}
          </NavLink>
        ))}
        <div className="spacer" />
        <div className="who">{user?.email}<br />{user?.role}</div>
        <button className="secondary small" onClick={signOut}>Sign out</button>
      </nav>
      <main className="main"><Outlet /></main>
      <ChatWidget />
    </div>
  );
}

/** Wrapper for pages that are public but also reachable from inside the app (e.g. About). */
export function PublicShell() {
  return <div style={{ maxWidth: 760, margin: "0 auto", padding: "1.5rem" }}><Outlet /></div>;
}

export function ShellRoute() {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return <p className="muted" style={{ padding: "2rem" }}>Loading...</p>;
  return isAuthenticated ? <Layout /> : <PublicShell />;
}
