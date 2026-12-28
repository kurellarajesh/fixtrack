import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, errorMessage } from "../api/client";
import { PRIORITIES, type Priority, type WorkOrder } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import Alert from "../components/Alert";
import AssignPanel from "../components/AssignPanel";
import { PriorityBadge, SlaBadge, StatusBadge } from "../components/Badges";
import ReasonForm from "../components/ReasonForm";
import Timeline from "../components/Timeline";
import { PRIORITY_LABELS, formatDateTime, formatMinutes } from "../utils/format";
import { availableActions, canAssign, canChangePriority, canComment, isManager, type WorkflowAction } from "../utils/workflow";

type Panel = { kind: "action"; action: WorkflowAction } | { kind: "assign" } | null;
const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export default function TicketDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [ticket, setTicket] = useState<WorkOrder | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  const [comment, setComment] = useState("");
  const [newPriority, setNewPriority] = useState<Priority | "">("");

  const load = useCallback(() => {
    api.get<WorkOrder>(`/work-orders/${id}`).then(({ data }) => setTicket(data)).catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);

  /** Every action answers with the updated ticket, so the page can show the new state without a second request. */
  async function run(request: () => Promise<{ data: WorkOrder }>, success: string): Promise<boolean> {
    setError(""); setNotice("");
    try {
      const { data } = await request();
      setTicket(data);
      setNotice(success);
      setPanel(null);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    }
  }

  const transition = (to: string, note?: string) => api.post<WorkOrder>(`/work-orders/${id}/transition`, note ? { to, note } : { to });

  if (!ticket || !user) return error ? <Alert>{error}</Alert> : <p className="muted">Loading...</p>;

  const actions = availableActions(ticket, user);
  const manager = isManager(user);

  function choose(action: WorkflowAction) {
    if (action.note === "none") void run(() => transition(action.to), `${action.label}: done.`);
    else setPanel({ kind: "action", action });
  }

  async function addComment(e: FormEvent) {
    e.preventDefault();
    if (await run(() => api.post<WorkOrder>(`/work-orders/${id}/comments`, { message: comment.trim() }), "Comment added.")) setComment("");
  }

  const { sla } = ticket;
  return (
    <div>
      <p><Link to="/tickets">&larr; Tickets</Link></p>
      <div className="row spread">
        <h1>{ticket.ticketNumber}: {ticket.title}</h1>
        <div className="row">
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
          {ticket.escalationLevel > 0 && <span className="badge bad">Escalated level {ticket.escalationLevel}</span>}
        </div>
      </div>
      <Alert kind="success">{notice}</Alert>
      <Alert>{error}</Alert>

      {(actions.length > 0 || (manager && canAssign(ticket))) && !panel && (
        <div className="row" style={{ marginBottom: "1rem" }}>
          {actions.map((a) => <button key={a.to + a.label} className={a.danger ? "danger" : ""} onClick={() => choose(a)}>{a.label}</button>)}
          {manager && canAssign(ticket) && <button className="secondary" onClick={() => setPanel({ kind: "assign" })}>{ticket.assignee ? "Reassign" : "Assign"}</button>}
        </div>
      )}

      {panel?.kind === "action" && (
        <ReasonForm
          label={panel.action.notePrompt ?? "Reason"}
          submitLabel={panel.action.label}
          required={panel.action.note === "required"}
          danger={panel.action.danger}
          onCancel={() => setPanel(null)}
          onSubmit={async (note) => { await run(() => transition(panel.action.to, note), `${panel.action.label}: done.`); }}
        />
      )}
      {panel?.kind === "assign" && (
        <AssignPanel
          ticketId={ticket.id}
          onClose={() => setPanel(null)}
          onAssign={async (assigneeId) => { await run(() => api.post<WorkOrder>(`/work-orders/${id}/assign`, { assigneeId }), "Technician assigned."); }}
          onAutoAssign={async () => { await run(() => api.post<WorkOrder>(`/work-orders/${id}/auto-assign`), "Assigned to the best match."); }}
        />
      )}

      <div className="grid2">
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Details</h2>
          <p style={{ whiteSpace: "pre-wrap" }}>{ticket.description}</p>
          <table>
            <tbody>
              <tr><th>Building</th><td>{ticket.building.name}{ticket.locationDetail && ` (${ticket.locationDetail})`}</td></tr>
              <tr><th>Category</th><td>{titleCase(ticket.category)}</td></tr>
              <tr><th>Reported by</th><td>{ticket.requester.name}</td></tr>
              <tr><th>Assigned to</th><td>{ticket.assignee?.name ?? <span className="muted">Nobody yet</span>}</td></tr>
              <tr><th>Reported</th><td>{formatDateTime(ticket.createdAt)}</td></tr>
              {ticket.reopenCount > 0 && <tr><th>Reopened</th><td>{ticket.reopenCount} time(s)</td></tr>}
            </tbody>
          </table>
          {ticket.resolutionNotes && <Alert kind="info">Resolution: {ticket.resolutionNotes}</Alert>}
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Service levels</h2>
          <table>
            <tbody>
              <tr><th>Respond by</th><td>{formatDateTime(ticket.responseDueAt)}<div><SlaBadge state={sla.response} /></div></td></tr>
              <tr>
                <th>Resolve by</th>
                <td>
                  {formatDateTime(ticket.resolutionDueAt)}
                  <div><SlaBadge state={sla.resolution} />{sla.minutesToResolutionDue !== null && <span className="muted"> {formatMinutes(sla.minutesToResolutionDue)}</span>}</div>
                </td>
              </tr>
              {ticket.onHoldSince && <tr><th>On hold since</th><td>{formatDateTime(ticket.onHoldSince)}<div className="muted">The clock is paused.</div></td></tr>}
            </tbody>
          </table>
          {manager && canChangePriority(ticket) && (
            <div className="row" style={{ marginTop: ".8rem" }}>
              <select aria-label="New priority" value={newPriority} onChange={(e) => setNewPriority(e.target.value as Priority | "")}>
                <option value="">Change priority...</option>
                {PRIORITIES.filter((p) => p !== ticket.priority).map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
              </select>
              <button className="secondary small" disabled={!newPriority}
                onClick={() => run(() => api.put<WorkOrder>(`/work-orders/${id}/priority`, { priority: newPriority }), "Priority changed; deadlines were recalculated.").then(() => setNewPriority(""))}>
                Change
              </button>
            </div>
          )}
        </div>
      </div>

      <h2>Activity</h2>
      {canComment(ticket) && (
        <form className="card" onSubmit={addComment}>
          <div className="field">
            <label htmlFor="comment">Add a comment</label>
            <textarea id="comment" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
          </div>
          <button type="submit" disabled={!comment.trim()}>Add comment</button>
        </form>
      )}
      <div className="card"><Timeline events={ticket.events ?? []} /></div>
    </div>
  );
}
