import { useEffect, useState } from "react";
import { api, errorMessage } from "../api/client";
import type { Suggestion } from "../api/types";
import Alert from "./Alert";

const MATCH_LABEL = { EXACT: "Specialist", GENERALIST: "Generalist", OTHER: "Other specialty" } as const;

interface Props {
  ticketId: number;
  onAssign(assigneeId: number): Promise<void>;
  onAutoAssign(): Promise<void>;
  onClose(): void;
}

/** Ranked technicians for a ticket (best first), with one-click assignment. */
export default function AssignPanel({ ticketId, onAssign, onAutoAssign, onClose }: Props) {
  const [items, setItems] = useState<Suggestion[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<Suggestion[]>(`/work-orders/${ticketId}/suggestions`).then(({ data }) => setItems(data)).catch((e) => setError(errorMessage(e)));
  }, [ticketId]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div className="row spread">
        <h2 style={{ margin: 0 }}>Assign a technician</h2>
        <div className="row">
          <button disabled={busy || !items?.length} onClick={() => act(onAutoAssign)}>Auto-assign best match</button>
          <button className="secondary" onClick={onClose}>Close</button>
        </div>
      </div>
      <p className="muted">Ranked by specialty match, then by the lowest priority-weighted workload.</p>
      <Alert>{error}</Alert>
      {items && items.length === 0 && <p className="muted">There is no other active technician to assign this ticket to.</p>}
      {items && items.length > 0 && (
        <table>
          <thead><tr><th>#</th><th>Technician</th><th>Match</th><th className="num">Open tickets</th><th className="num">Workload</th><th /></tr></thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.technician.id}>
                <td>{s.rank}</td>
                <td>{s.technician.name}{s.technician.specialty && <span className="muted"> ({s.technician.specialty.toLowerCase()})</span>}</td>
                <td>{MATCH_LABEL[s.specialtyMatch]}</td>
                <td className="num">{s.openTickets}</td><td className="num">{s.workload}</td>
                <td><button className="small" disabled={busy} onClick={() => act(() => onAssign(s.technician.id))}>Assign</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
