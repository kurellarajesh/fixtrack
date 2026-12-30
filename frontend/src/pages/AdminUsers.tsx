import { useState } from "react";
import { api, errorMessage } from "../api/client";
import { CATEGORIES, ROLES, type Category, type Role, type User } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import Alert from "../components/Alert";
import Pagination from "../components/Pagination";
import { usePaginated } from "../hooks/usePaginated";
import { formatDate } from "../utils/format";

const ROLE_LABELS: Record<Role, string> = { ADMIN: "Administrator", MANAGER: "Manager", TECHNICIAN: "Technician", REQUESTER: "Requester" };
const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

function UserRow({ user, isMe, onSaved, onError }: { user: User; isMe: boolean; onSaved(message: string): void; onError(message: string): void }) {
  const [role, setRole] = useState<Role>(user.role);
  const [specialty, setSpecialty] = useState<Category | "">(user.specialty ?? "");
  const [active, setActive] = useState(user.isActive);
  const dirty = role !== user.role || specialty !== (user.specialty ?? "") || active !== user.isActive;

  async function save() {
    onError("");
    try {
      await api.patch(`/users/${user.id}`, { role, specialty: role === "TECHNICIAN" && specialty ? specialty : null, isActive: active });
      onSaved(`Updated ${user.email}.`);
    } catch (e) {
      onError(errorMessage(e));
      setRole(user.role); setSpecialty(user.specialty ?? ""); setActive(user.isActive); // show what is really stored
    }
  }

  return (
    <tr>
      <td>{user.email}{isMe && <span className="muted"> (you)</span>}</td>
      <td>{`${user.firstName} ${user.lastName}`.trim()}</td>
      <td>{formatDate(user.createdAt)}</td>
      <td>
        <select aria-label={`Role for ${user.email}`} value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
      </td>
      <td>
        <select aria-label={`Specialty for ${user.email}`} value={specialty} disabled={role !== "TECHNICIAN"} onChange={(e) => setSpecialty(e.target.value as Category | "")}>
          <option value="">{role === "TECHNICIAN" ? "Generalist" : "-"}</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
        </select>
      </td>
      <td><label><input type="checkbox" aria-label={`Active ${user.email}`} checked={active} onChange={(e) => setActive(e.target.checked)} /> Active</label></td>
      <td><button className="small" disabled={!dirty} onClick={save}>Save</button></td>
    </tr>
  );
}

export default function AdminUsers() {
  const { user: me } = useAuth();
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const list = usePaginated<User>("/users", { search, role });

  return (
    <div>
      <h1>Users and roles</h1>
      <p className="muted">New accounts start as Requesters. Promote people here. You cannot remove your own admin access, and the last active administrator is protected.</p>
      <Alert kind="success">{notice}</Alert>
      <Alert>{error || list.error}</Alert>
      <div className="filters">
        <input aria-label="Search users" placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Role filter" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">All roles</option>
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
      </div>
      <table>
        <thead><tr><th>Email</th><th>Name</th><th>Joined</th><th>Role</th><th>Specialty</th><th>Status</th><th /></tr></thead>
        <tbody>
          {list.items.map((u) => (
            // The key includes the stored values, so a row resets to the server's truth after a reload.
            <UserRow key={`${u.id}-${u.role}-${u.specialty}-${u.isActive}`} user={u} isMe={u.id === me?.id} onError={setError} onSaved={(m) => { setNotice(m); void list.reload(); }} />
          ))}
          {!list.loading && list.items.length === 0 && <tr><td colSpan={7} className="muted">No users found.</td></tr>}
        </tbody>
      </table>
      <Pagination page={list.page} totalPages={list.totalPages} onChange={list.setPage} />
    </div>
  );
}
