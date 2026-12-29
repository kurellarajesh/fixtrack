import { useState } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage } from "../api/client";
import type { AppNotification } from "../api/types";
import Alert from "../components/Alert";
import Pagination from "../components/Pagination";
import { announceNotificationsChanged } from "../hooks/useUnreadCount";
import { usePaginated } from "../hooks/usePaginated";
import { formatDateTime } from "../utils/format";

export default function Notifications() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [error, setError] = useState("");
  const list = usePaginated<AppNotification>("/notifications", { unreadOnly });

  async function change(request: () => Promise<unknown>) {
    setError("");
    try {
      await request();
      await list.reload();
      announceNotificationsChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const unreadOnPage = list.items.some((n) => !n.isRead);

  return (
    <div style={{ maxWidth: 820 }}>
      <div className="row spread">
        <h1>Notifications</h1>
        <button className="secondary" disabled={!unreadOnPage && !unreadOnly} onClick={() => change(() => api.post("/notifications/read-all"))}>Mark all as read</button>
      </div>
      <Alert>{error || list.error}</Alert>
      <div className="filters">
        <label><input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} /> Unread only</label>
      </div>
      <table>
        <tbody>
          {list.items.map((n) => (
            <tr key={n.id} style={n.isRead ? { opacity: 0.65 } : { fontWeight: 600 }}>
              <td>
                {n.workOrderId ? <Link to={`/tickets/${n.workOrderId}`}>{n.message}</Link> : n.message}
                <div className="muted" style={{ fontWeight: 400 }}>{formatDateTime(n.createdAt)}</div>
              </td>
              <td style={{ width: 120 }}>
                {n.isRead ? <span className="muted">Read</span> : <button className="secondary small" onClick={() => change(() => api.post(`/notifications/${n.id}/read`))}>Mark as read</button>}
              </td>
            </tr>
          ))}
          {!list.loading && list.items.length === 0 && <tr><td className="muted">{unreadOnly ? "You have no unread notifications." : "No notifications yet."}</td></tr>}
        </tbody>
      </table>
      <Pagination page={list.page} totalPages={list.totalPages} onChange={list.setPage} />
    </div>
  );
}
