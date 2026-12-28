import { useState } from "react";
import { Link } from "react-router-dom";
import { CATEGORIES, PRIORITIES, STATUSES, type WorkOrder } from "../api/types";
import Alert from "../components/Alert";
import { PriorityBadge, SlaBadge, StatusBadge } from "../components/Badges";
import Pagination from "../components/Pagination";
import { usePaginated } from "../hooks/usePaginated";
import { PRIORITY_LABELS, STATUS_LABELS, formatMinutes } from "../utils/format";

const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export default function Tickets() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [category, setCategory] = useState("");
  const [mine, setMine] = useState(false);
  const [overdue, setOverdue] = useState(false);
  const [sort, setSort] = useState("newest");
  const list = usePaginated<WorkOrder>("/work-orders", { search, status, priority, category, mine, overdue, sort });

  return (
    <div>
      <div className="row spread">
        <h1>Tickets</h1>
        <Link className="btn" to="/tickets/new">Report a problem</Link>
      </div>
      <Alert>{list.error}</Alert>
      <div className="filters">
        <input aria-label="Search tickets" placeholder="Search title or ticket number" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Status filter" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        <select aria-label="Priority filter" value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">All priorities</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
        </select>
        <select aria-label="Category filter" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="dueSoonest">Deadline soonest</option>
        </select>
        <label><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> My tickets</label>
        <label><input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} /> Overdue only</label>
      </div>
      <table>
        <thead><tr><th>Ticket</th><th>Problem</th><th>Building</th><th>Priority</th><th>Status</th><th>Assigned to</th><th>Resolution deadline</th></tr></thead>
        <tbody>
          {list.items.map((t) => (
            <tr key={t.id}>
              <td><Link to={`/tickets/${t.id}`}>{t.ticketNumber}</Link></td>
              <td>{t.title}<div className="muted">{titleCase(t.category)}</div></td>
              <td>{t.building.name}</td>
              <td><PriorityBadge priority={t.priority} /></td>
              <td><StatusBadge status={t.status} />{t.escalationLevel > 0 && <> <span className="badge bad">Escalated L{t.escalationLevel}</span></>}</td>
              <td>{t.assignee?.name ?? <span className="muted">Unassigned</span>}</td>
              <td><SlaBadge state={t.sla.resolution} />{t.sla.minutesToResolutionDue !== null && <div className="muted">{formatMinutes(t.sla.minutesToResolutionDue)}</div>}</td>
            </tr>
          ))}
          {!list.loading && list.items.length === 0 && <tr><td colSpan={7} className="muted">No tickets found.</td></tr>}
        </tbody>
      </table>
      <Pagination page={list.page} totalPages={list.totalPages} onChange={list.setPage} />
    </div>
  );
}
