import type { WorkOrderEvent } from "../api/types";
import { formatDateTime } from "../utils/format";

export default function Timeline({ events }: { events: WorkOrderEvent[] }) {
  if (events.length === 0) return <p className="muted">Nothing has happened yet.</p>;
  return (
    <ul className="timeline" aria-label="Ticket timeline">
      {events.map((e) => (
        <li key={e.id} className={e.type === "ESCALATED" ? "escalated" : e.type === "COMMENT" ? "comment" : ""}>
          <div>{e.message}</div>
          <div className="meta">{e.actor ? e.actor.name : "FixTrack (automatic)"} &middot; {formatDateTime(e.createdAt)}</div>
        </li>
      ))}
    </ul>
  );
}
